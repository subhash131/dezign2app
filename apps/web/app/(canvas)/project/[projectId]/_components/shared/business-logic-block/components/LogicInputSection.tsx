import React, { useState, useMemo } from "react";
import { Info, Code2, FileCode, Copy, Check, RotateCcw, AlertTriangle, ChevronDown, ChevronRight } from "lucide-react";
import { Label } from "@workspace/ui/components/label";
import { Button } from "@workspace/ui/components/button";
import { LocalTextarea } from "../../../backend-nodes/architecture-nodes/shared";
import { LogicMode, ConnectedDbItem } from "../types";
import { toPascalCase, toVarName } from "../utils";
import { formatPackageImportStatement } from "@/lib/utils/packageExportsRegistry";
import { useTypeScriptDiagnostics } from "../hooks/useTypeScriptDiagnostics";

interface LogicInputSectionProps {
  activeMode: LogicMode;
  prompt?: string;
  onPromptChange?: (val: string) => void;
  promptPlaceholder?: string;
  code?: string;
  onCodeChange?: (val: string) => void;
  codePlaceholder?: string;
  codeLanguageLabel?: string;
  nodeId?: string;
  functionName?: string;
  inputTypeName?: string;
  outputTypeName?: string;
  isAsync?: boolean;
  inputSchema?: Array<{ name: string; type: string; required?: boolean }>;
  returnSchema?: Array<{ name: string; type: string; required?: boolean }>;
  onResetContext?: () => void;
  contextType?: "endpoint" | "db_operation" | "transformer" | "langgraph";
  dbType?: string;
  connectedDatabases?: ConnectedDbItem[];
  importedTransformers?: import("../types").ImportedTransformerItem[];
  packageImports?: import("@workspace/canvas").TransformerPackageImport[];
}

function formatInterfaceFields(
  fields?: Array<{ name: string; type: string; required?: boolean }>,
): string {
  if (!fields || fields.length === 0) return "";
  return fields
    .map(
      (f) =>
        `  ${f.name || "field"}${f.required === false ? "?" : ""}: ${f.type || "string"};`,
    )
    .join("\n");
}

export const LogicInputSection = React.memo(function LogicInputSection({
  activeMode,
  prompt = "",
  onPromptChange,
  promptPlaceholder = "Describe the business logic in natural language (e.g., 'Validate user input, query the users table for active status, calculate discount, and return JSON summary')...",
  code = "",
  onCodeChange,
  codePlaceholder = "// Write inner function body statements (editable)\n// e.g.:\nconst usersList = await findAllUsers();\nawait publishKafkaEvent(KAFKA_TOPICS.USER_EVENT, { action: 'post', payload: body });\nreturn res.status(200).json({ success: true, data: usersList });",
  codeLanguageLabel = "TypeScript Function",
  nodeId,
  functionName,
  inputTypeName,
  outputTypeName,
  isAsync,
  inputSchema,
  returnSchema,
  onResetContext,
  contextType,
  dbType,
  connectedDatabases = [],
  importedTransformers = [],
  packageImports = [],
}: LogicInputSectionProps) {
  const [viewMode, setViewMode] = useState<"framed" | "preview">("framed");
  const [copied, setCopied] = useState(false);
  const [errorsExpanded, setErrorsExpanded] = useState(true);

  const safeFunctionName = useMemo(() => {
    if (!functionName) return "";
    return toVarName(functionName);
  }, [functionName]);

  const inputName = useMemo(() => {
    if (inputTypeName) return inputTypeName;
    if (safeFunctionName) return `${toPascalCase(safeFunctionName)}Input`;
    if (functionName) return `${toPascalCase(functionName)}Input`;
    return "TransformInput";
  }, [inputTypeName, safeFunctionName, functionName]);

  const outputName = useMemo(() => {
    if (outputTypeName) return outputTypeName;
    if (safeFunctionName) return `${toPascalCase(safeFunctionName)}Output`;
    if (functionName) return `${toPascalCase(functionName)}Output`;
    return "TransformOutput";
  }, [outputTypeName, safeFunctionName, functionName]);

  const isDbOp = contextType === "db_operation";

  const inputFieldNames = useMemo(() => {
    return (inputSchema || []).map((f) => f.name?.trim()).filter(Boolean);
  }, [inputSchema]);

  const effectiveOutputName = useMemo(() => {
    if (outputTypeName) return outputTypeName;
    if (isDbOp) return "void";
    if (safeFunctionName) return `${toPascalCase(safeFunctionName)}Output`;
    if (functionName) return `${toPascalCase(functionName)}Output`;
    return "TransformOutput";
  }, [outputTypeName, isDbOp, safeFunctionName, functionName]);

  const returnTypeAnnotation = useMemo(() => {
    if (effectiveOutputName.startsWith("Promise<")) return effectiveOutputName;
    if (isAsync) return `Promise<${effectiveOutputName}>`;
    return effectiveOutputName;
  }, [effectiveOutputName, isAsync]);

  const asyncKw = isAsync ? "async " : "";

  const trimmedCode = (code || "").trim();
  const hasFullDecl = /^(export\s+)?(async\s+)?function\s+/m.test(trimmedCode);

  const fullFileContent = useMemo(() => {
    if (!functionName) return code;
    const bodyFormatted = trimmedCode
      ? trimmedCode
          .split("\n")
          .map((l) => `  ${l}`)
          .join("\n")
      : "  // TODO: implement function logic";

    if (isDbOp) {
      const dbParamSig = (inputSchema || [])
        .map((p) => `${p.name}${p.required === false ? "?" : ""}: ${p.type || "string"}`)
        .join(", ");
      const fnContent = hasFullDecl
        ? trimmedCode
        : `export ${asyncKw}function ${safeFunctionName || functionName}(${dbParamSig}): ${returnTypeAnnotation} {\n${bodyFormatted}\n}`;

      const isPostgres = dbType === "postgres" || dbType === "postgresql";
      const otherDbImports = (connectedDatabases || [])
        .map((cd) => `import { ${cd.varName} } from "${cd.importPath}";`)
        .join("\n");
      const defaultImport = isPostgres
        ? `import { query, pool } from "@/lib/db";`
        : `import { db } from "@/lib/db";`;
      const importsStr = otherDbImports
        ? `${defaultImport}\n${otherDbImports}\n\n`
        : `${defaultImport}\n\n`;

      return `${importsStr}${fnContent}\n`;
    }

    const hasInputFields = inputFieldNames.length > 0;
    const shouldEmitInputInterface =
      hasInputFields || (hasFullDecl && trimmedCode.includes(inputName));

    const paramSignature = hasInputFields
      ? `{ ${inputFieldNames.join(", ")} }: ${inputName}`
      : "";

    const fnContent = hasFullDecl
      ? trimmedCode
      : `export ${asyncKw}function ${safeFunctionName}(${paramSignature}): ${returnTypeAnnotation} {\n${bodyFormatted}\n}`;

    const packageImportsStr = (packageImports || [])
      .map(formatPackageImportStatement)
      .filter(Boolean)
      .join("\n");

    const transformerImportsStr = (importedTransformers || [])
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
      ? `export interface ${inputName} {\n${formatInterfaceFields(inputSchema)}\n}\n\n`
      : "";

    return `${topImports}${inputInterfaceStr}export interface ${effectiveOutputName} {\n${formatInterfaceFields(returnSchema)}\n}\n\n${fnContent}\n`;
  }, [
    functionName,
    safeFunctionName,
    inputFieldNames,
    inputName,
    effectiveOutputName,
    returnTypeAnnotation,
    asyncKw,
    trimmedCode,
    hasFullDecl,
    code,
    inputSchema,
    returnSchema,
    isDbOp,
    dbType,
    connectedDatabases,
    importedTransformers,
    packageImports,
  ]);

  const headerLineCount = useMemo(() => {
    if (!fullFileContent || !functionName) return 0;
    const lines = fullFileContent.split("\n");
    const fnIdx = lines.findIndex((l) =>
      /^(export\s+)?(async\s+)?function\s+/.test(l.trim()),
    );
    return fnIdx >= 0 ? fnIdx + 1 : 0;
  }, [fullFileContent, functionName]);

  const { diagnostics } = useTypeScriptDiagnostics({
    enabled: activeMode === "code" && Boolean(functionName) && Boolean(code?.trim()),
    modelKey: nodeId || functionName || "logic",
    fullFileContent,
    headerLineCount,
    nodeId,
    packageImports,
    importedTransformers,
    isDbOp,
  });

  const handleCopy = () => {
    if (!fullFileContent) return;
    navigator.clipboard.writeText(fullFileContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  if (activeMode === "natural_language") {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <Label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
            <span>Natural Language Prompt / Spec</span>
          </Label>
          <div className="flex items-center gap-1.5">
            {onResetContext && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onResetContext}
                className="h-6 px-1.5 text-[10px] text-muted-foreground hover:text-foreground gap-1 border border-border/40 hover:bg-secondary cursor-pointer"
                title="Reset prompt to default schema context"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>Reset Context</span>
              </Button>
            )}
            <span className="text-[9px] font-mono text-muted-foreground bg-secondary/50 px-1.5 py-0.5 rounded border border-border/50">
              ✨ AI Transformation
            </span>
          </div>
        </div>

        <LocalTextarea
          value={prompt}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => onPromptChange?.(e.target.value)}
          placeholder={promptPlaceholder}
          data-gramm="false"
          className="text-xs min-h-[120px] resize-y bg-background leading-relaxed placeholder:text-muted-foreground/50 border-border/50 focus-visible:ring-1 focus-visible:ring-ring"
        />

        <div className="flex items-start gap-1.5 text-[10px] text-muted-foreground leading-tight bg-secondary/20 p-2 rounded border border-border/40">
          <Info className="w-3 h-3 text-muted-foreground shrink-0 mt-0.5" />
          <span>
            {contextType === "db_operation"
              ? "Specify query logic and directives using the schema context above. Use AI Generate Code to produce clean, type-safe database query functions."
              : "Write instructions in plain language. The AI compiler will automatically convert this into production code when generating the microservice."}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <Label className="text-[11px] font-semibold text-muted-foreground font-mono flex items-center gap-1.5">
          <span>{codeLanguageLabel}</span>
          {functionName && (
            <span className="text-amber-400/90 font-bold">({functionName})</span>
          )}
        </Label>

        {functionName ? (
          <div className="flex items-center gap-1">
            <div className="flex items-center bg-secondary/40 p-0.5 rounded-md border border-border/40 text-[10px] font-mono">
              <button
                type="button"
                onClick={() => setViewMode("framed")}
                className={`px-1.5 py-0.5 rounded transition-colors flex items-center gap-1 ${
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
                className={`px-1.5 py-0.5 rounded transition-colors flex items-center gap-1 ${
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
              className="h-6 px-1.5 text-[10px] font-mono text-muted-foreground hover:text-foreground bg-secondary/30 hover:bg-secondary/60 rounded border border-border/40 transition-colors flex items-center gap-1"
              title="Copy complete TypeScript function file"
            >
              {copied ? <Check size={10} className="text-emerald-400" /> : <Copy size={10} />}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
          </div>
        ) : (
          <span className="text-[9px] font-mono text-muted-foreground bg-secondary/50 px-1.5 py-0.5 rounded border border-border/50">
            {"</> Direct Logic"}
          </span>
        )}
      </div>

      {diagnostics.length > 0 && (
        <div className="flex flex-col rounded-lg border border-destructive/50 bg-destructive/10 text-destructive overflow-hidden">
          <button
            type="button"
            onClick={() => setErrorsExpanded((prev) => !prev)}
            className="flex items-center justify-between px-2.5 py-1.5 text-[11px] font-semibold hover:bg-destructive/15 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                TypeScript Build Error{diagnostics.length > 1 ? "s" : ""} ({diagnostics.length})
              </span>
            </span>
            {errorsExpanded ? (
              <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-80" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-80" />
            )}
          </button>
          {errorsExpanded && (
            <div className="flex flex-col gap-1 px-2.5 pb-2 pt-0.5 max-h-[150px] overflow-y-auto border-t border-destructive/20">
              {diagnostics.map((diag, idx) => {
                const displayLine =
                  viewMode === "preview" || hasFullDecl ? diag.line : diag.bodyLine;
                const locationLabel =
                  viewMode === "framed" && !hasFullDecl && diag.line <= headerLineCount
                    ? `Signature:${diag.column}`
                    : `Line ${displayLine}:${diag.column}`;
                return (
                  <div
                    key={`${diag.code}-${diag.line}-${diag.column}-${idx}`}
                    className="flex items-start gap-1.5 text-[10px] font-mono leading-snug text-destructive/95"
                  >
                    <span className="px-1 py-0.2 rounded bg-destructive/20 border border-destructive/30 font-semibold shrink-0">
                      TS{diag.code}
                    </span>
                    <span className="text-destructive/80 shrink-0">{locationLabel}</span>
                    <span className="break-words">{diag.message}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {viewMode === "preview" && functionName ? (
        <div className={`flex flex-col rounded-lg border ${diagnostics.length > 0 ? "border-destructive/60" : "border-border/60"} bg-secondary/15 overflow-hidden shadow-inner`}>
          <div className="flex items-center justify-between px-3 py-1.5 bg-muted/40 border-b border-border/40 font-mono text-[10px] text-muted-foreground select-none">
            <span>
              {isDbOp
                ? `src/db/helpers/${functionName}.ts (Generated TypeScript File)`
                : `src/${functionName}.ts (Generated TypeScript File)`}
            </span>
          </div>
          <pre className="p-3 text-[11px] font-mono leading-relaxed text-foreground/90 overflow-x-auto whitespace-pre bg-background/50 selection:bg-purple-500/20">
            {fullFileContent}
          </pre>
        </div>
      ) : functionName && (!hasFullDecl || isDbOp) ? (
        <div className={`flex flex-col rounded-lg border ${diagnostics.length > 0 ? "border-destructive/60" : "border-border/60"} bg-secondary/15 overflow-hidden shadow-inner`}>
          {/* Top Outer Function Signature Bar */}
          <div className="px-3 py-2 bg-muted/40 border-b border-border/40 text-xs font-mono select-none overflow-x-auto">
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="text-purple-400 font-semibold">export</span>
              {isAsync && <span className="text-sky-400 font-semibold">async</span>}
              <span className="text-blue-400 font-semibold">function</span>
              <span className="text-amber-300 font-bold">{safeFunctionName || functionName}</span>
              {isDbOp ? (
                inputSchema && inputSchema.length > 0 ? (
                  <>
                    <span className="text-muted-foreground">( </span>
                    {inputSchema.map((param, idx) => (
                      <React.Fragment key={param.name || idx}>
                        {idx > 0 && <span className="text-muted-foreground">, </span>}
                        {param.name.startsWith("{") && param.name.endsWith("}") ? (
                          <>
                            <span className="text-muted-foreground">&#123; </span>
                            <span className="text-emerald-400 font-medium">
                              {param.name.slice(1, -1).trim()}
                            </span>
                            <span className="text-muted-foreground"> &#125;</span>
                          </>
                        ) : (
                          <span className="text-emerald-400 font-medium">{param.name}</span>
                        )}
                        {param.required === false && <span className="text-amber-400">?</span>}
                        <span className="text-muted-foreground">: </span>
                        <span className="text-cyan-400 font-medium">{param.type || "string"}</span>
                      </React.Fragment>
                    ))}
                    <span className="text-muted-foreground"> ): </span>
                  </>
                ) : (
                  <span className="text-muted-foreground">(): </span>
                )
              ) : inputFieldNames.length > 0 ? (
                <>
                  <span className="text-muted-foreground">( </span>
                  <span className="text-muted-foreground">&#123; </span>
                  <span className="text-emerald-400 font-medium">
                    {inputFieldNames.join(", ")}
                  </span>
                  <span className="text-muted-foreground"> &#125;</span>
                  <span className="text-muted-foreground"> : </span>
                  <span className="text-cyan-400 font-medium">{inputName}</span>
                  <span className="text-muted-foreground"> ): </span>
                </>
              ) : (
                <span className="text-muted-foreground">(): </span>
              )}
              <span className="text-cyan-400 font-medium">{returnTypeAnnotation}</span>
              <span className="text-muted-foreground font-bold">&#123;</span>
            </div>
          </div>

          {/* Inner Editable Body Area */}
          <div className="p-2 pl-5 bg-background/50 flex flex-col gap-1.5">
            {importedTransformers && importedTransformers.length > 0 && (
              <div className="p-2 rounded bg-purple-500/10 border border-purple-500/20 text-[10px] font-mono flex flex-col gap-1 select-none">
                <div className="flex items-center justify-between text-purple-300 font-semibold">
                  <span>// ── Imported Transformers (Ready to invoke) ──</span>
                  <span className="text-[9px] text-muted-foreground">{importedTransformers.length} available</span>
                </div>
                {importedTransformers.map((t) => (
                  <div
                    key={t.id || t.name}
                    className="flex items-center justify-between gap-2 py-0.5 px-1 rounded hover:bg-purple-500/15 group/t transition-colors"
                  >
                    <span className="text-muted-foreground font-mono truncate">
                      <span className="text-purple-400 font-medium">// {t.isAsync ? "await " : ""}{t.name}</span>
                      <span className="text-muted-foreground/80">({t.inputSignature || ""}): {t.outputSignature || "Record<string, unknown>"}</span>
                      {t.isCircular && (
                        <span className="ml-1.5 text-[9px] text-amber-400 font-sans font-medium">
                          ⚠️ circular
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const snippet = t.exampleCall || (t.isAsync ? `const ${t.name}Result = await ${t.name}({ /* ... */ });` : `const ${t.name}Result = ${t.name}({ /* ... */ });`);
                        const updated = code ? `${code.trimEnd()}\n${snippet}\n` : `${snippet}\n`;
                        onCodeChange?.(updated);
                      }}
                      className="shrink-0 text-[9px] px-1.5 py-0.5 rounded bg-purple-500/20 hover:bg-purple-500/30 text-purple-300 border border-purple-500/30 transition-colors cursor-pointer flex items-center gap-1 opacity-80 group-hover/t:opacity-100"
                      title={`Insert ${t.name} call example`}
                    >
                      <span>+ Insert</span>
                    </button>
                  </div>
                ))}
                {importedTransformers.some((t) => t.isCircular) && (
                  <div className="mt-1 pt-1 border-t border-purple-500/20 text-[9px] text-amber-400/90 font-sans flex items-center gap-1 select-none">
                    <span>⚠️ Mutual circular reference detected. Ensure terminating base conditions exist in your logic to avoid infinite call loops.</span>
                  </div>
                )}
              </div>
            )}

            {packageImports && packageImports.length > 0 && (
              <div className="p-2 rounded bg-indigo-500/10 border border-indigo-500/20 text-[10px] font-mono flex flex-col gap-1.5 select-none">
                <div className="flex items-center justify-between text-indigo-300 font-semibold">
                  <span>// ── Package Functions & Utilities (Installed in scope) ──</span>
                  <span className="text-[9px] text-muted-foreground">{packageImports.length} package(s)</span>
                </div>
                <div className="flex flex-col gap-1">
                  {packageImports.map((pkg) => {
                    const fns = [
                      ...(pkg.defaultImport ? [{ name: pkg.defaultImport, isDefault: true }] : []),
                      ...(pkg.namespaceImport ? [{ name: pkg.namespaceImport.replace(/^\*\s+as\s+/, ""), isNamespace: true }] : []),
                      ...(pkg.namedImports || []).map((name) => ({ name, isDefault: false })),
                    ];
                    return (
                      <div key={pkg.id || pkg.packageName} className="flex flex-wrap items-center gap-1.5">
                        <span className="text-indigo-400/90 font-medium">{pkg.packageName}:</span>
                        {fns.map((fn) => (
                          <button
                            key={fn.name}
                            type="button"
                            onClick={() => {
                              const snippet = `const result = ${fn.name}(/* ... */);`;
                              const updated = code ? `${code.trimEnd()}\n${snippet}\n` : `${snippet}\n`;
                              onCodeChange?.(updated);
                            }}
                            className="px-1.5 py-0.5 rounded text-[9.5px] font-mono bg-indigo-500/15 hover:bg-indigo-500/30 text-indigo-200 border border-indigo-500/30 transition-colors cursor-pointer flex items-center gap-1"
                            title={`Click to insert ${fn.name}(...) into logic code`}
                          >
                            <span>{fn.name}</span>
                            <span className="text-[8px] opacity-70">+</span>
                          </button>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <LocalTextarea
              value={code}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => onCodeChange?.(e.target.value)}
              placeholder={codePlaceholder}
              debounceMs={400}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              data-gramm="false"
              className="w-full text-[11px] min-h-[140px] resize-y bg-transparent border-0 focus-visible:ring-0 shadow-none font-mono leading-relaxed placeholder:text-muted-foreground/40 pl-0 focus:outline-none"
            />
          </div>

          {/* Bottom Outer Function Closing Brace Bar */}
          <div className="px-3 py-1.5 bg-muted/40 border-t border-border/40 text-xs font-mono text-muted-foreground select-none">
            <span className="font-bold text-muted-foreground">&#125;</span>
          </div>
        </div>
      ) : (
        <LocalTextarea
          value={code}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => onCodeChange?.(e.target.value)}
          placeholder={codePlaceholder}
          debounceMs={400}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          data-gramm="false"
          className="text-[11px] min-h-[140px] resize-y bg-background font-mono leading-relaxed placeholder:text-muted-foreground/40 border-border/50 focus-visible:ring-1 focus-visible:ring-ring"
        />
      )}

      {functionName ? (
        <div className="flex items-start gap-1.5 text-[10px] text-muted-foreground leading-tight bg-secondary/20 p-2 rounded border border-border/40 font-mono">
          <Info className="w-3 h-3 text-muted-foreground shrink-0 mt-0.5" />
          <span>
            {isDbOp ? (
              <>
                {dbType === "postgres" || dbType === "postgresql" ? (
                  <>
                    Database clients available: <code className="text-emerald-400 font-semibold">query</code>,{" "}
                    <code className="text-emerald-400 font-semibold">withTransaction</code>,{" "}
                    <code className="text-emerald-400 font-semibold">pool</code> (primary)
                    {connectedDatabases && connectedDatabases.length > 0 && (
                      <>
                        {connectedDatabases.map((cd) => (
                          <React.Fragment key={cd.id}>
                            {", "}
                            <code className={cd.isRedis ? "text-amber-400 font-semibold" : "text-blue-400 font-semibold"}>
                              {cd.varName}
                            </code>
                            <span className="text-[9px] text-muted-foreground"> ({cd.label})</span>
                          </React.Fragment>
                        ))}
                      </>
                    )}
                    {". "}
                    Helper queries use <code className="text-emerald-400 font-semibold">$1, $2</code> placeholders with{" "}
                    <code className="text-emerald-400 font-semibold">RETURNING *</code>. Return type:{" "}
                    <code className="text-cyan-400 font-semibold">{returnTypeAnnotation}</code>.
                  </>
                ) : (
                  <>
                    Database clients available: <code className="text-emerald-400 font-semibold">db</code> (primary)
                    {connectedDatabases && connectedDatabases.length > 0 && (
                      <>
                        {connectedDatabases.map((cd) => (
                          <React.Fragment key={cd.id}>
                            {", "}
                            <code className={cd.isRedis ? "text-amber-400 font-semibold" : "text-blue-400 font-semibold"}>
                              {cd.varName}
                            </code>
                            <span className="text-[9px] text-muted-foreground"> ({cd.label})</span>
                          </React.Fragment>
                        ))}
                      </>
                    )}
                    {". "}
                    Helper statements: <code className="text-emerald-400 font-semibold">stmtFindAll</code>,{" "}
                    <code className="text-emerald-400 font-semibold">stmtFindById</code>,{" "}
                    <code className="text-emerald-400 font-semibold">stmtDelete</code>. Return type:{" "}
                    <code className="text-cyan-400 font-semibold">{returnTypeAnnotation}</code>.
                  </>
                )}
              </>
            ) : (
              <>
                {inputFieldNames.length > 0 ? (
                  <>
                    Parameters accessible via{" "}
                    <code className="text-emerald-400 font-semibold">
                      {`{ ${inputFieldNames.join(", ")} }`}
                    </code>{" "}
                    (<code className="text-cyan-400">{inputName}</code>).{" "}
                  </>
                ) : (
                  <>No input parameters configured. </>
                )}
                Return shape must match{" "}
                <code className="text-cyan-400">{effectiveOutputName}</code>.
              </>
            )}
          </span>
        </div>
      ) : (
        <div className="flex items-start gap-1.5 text-[10px] text-muted-foreground leading-tight bg-secondary/20 p-2 rounded border border-border/40 font-mono">
          <Info className="w-3 h-3 text-muted-foreground shrink-0 mt-0.5" />
          <span>Write inner function body statements.</span>
        </div>
      )}
    </div>
  );
});
LogicInputSection.displayName = "LogicInputSection";

