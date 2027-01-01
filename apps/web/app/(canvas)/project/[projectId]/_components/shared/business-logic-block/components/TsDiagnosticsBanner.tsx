"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight } from "lucide-react";
import type { TsDiagnosticItem } from "@/lib/stores/transformerDiagnosticsStore";
import type { CustomTypeItem, ReducerTypeImport, TransformerPackageImport } from "@workspace/canvas";
import { buildReducerFileContent, buildAuthHookFileContent } from "@/lib/utils/tsDiagnosticsService";
import { useTypeScriptDiagnostics } from "../hooks/useTypeScriptDiagnostics";

interface TsDiagnosticsBannerProps {
  diagnostics: TsDiagnosticItem[];
  title?: string;
  useBodyLine?: boolean;
  headerLineCount?: number;
  className?: string;
}

export const TsDiagnosticsBanner: React.FC<TsDiagnosticsBannerProps> = ({
  diagnostics,
  title = "TypeScript Build Error",
  useBodyLine = true,
  headerLineCount = 0,
  className = "",
}) => {
  const [expanded, setExpanded] = useState(true);

  if (!diagnostics || diagnostics.length === 0) return null;

  return (
    <div
      className={`flex flex-col rounded-lg border border-destructive/50 bg-destructive/10 text-destructive overflow-hidden ${className}`}
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex items-center justify-between px-2.5 py-1.5 text-[11px] font-semibold hover:bg-destructive/15 transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>
            {title}
            {diagnostics.length > 1 ? "s" : ""} ({diagnostics.length})
          </span>
        </span>
        {expanded ? (
          <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-80" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-80" />
        )}
      </button>
      {expanded && (
        <div className="flex flex-col gap-1 px-2.5 pb-2 pt-0.5 max-h-[150px] overflow-y-auto border-t border-destructive/20">
          {diagnostics.map((diag, idx) => {
            const displayLine = useBodyLine ? diag.bodyLine : diag.line;
            const locationLabel =
              useBodyLine && headerLineCount > 0 && diag.line <= headerLineCount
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
  );
};

interface ReducerTsDiagnosticsBannerProps {
  modelKey: string;
  reducerName: string;
  code: string;
  fieldType?: string;
  isArray?: boolean;
  customTypeName?: string;
  packageImports?: TransformerPackageImport[];
  typeImports?: ReducerTypeImport[];
  availableCustomTypes?: CustomTypeItem[];
  reducerType?: string;
  reducerActions?: string[];
  reducerInputFields?: Array<{ name: string; type: string; required?: boolean }>;
  className?: string;
}

export const ReducerTsDiagnosticsBanner: React.FC<ReducerTsDiagnosticsBannerProps> = ({
  modelKey,
  reducerName,
  code,
  fieldType,
  isArray,
  customTypeName,
  packageImports,
  typeImports,
  availableCustomTypes,
  reducerType,
  reducerActions,
  reducerInputFields,
  className,
}) => {
  const {
    fullFileContent,
    headerLineCount,
    packageImports: resolvedPackageImports,
    typeImports: resolvedTypeImports,
  } = useMemo(
    () =>
      buildReducerFileContent({
        reducerName,
        reducerCode: code,
        fieldType,
        isArray,
        customTypeName,
        packageImports,
        typeImports,
        availableCustomTypes,
        reducerType,
        reducerActions,
        reducerInputFields,
      }),
    [
      reducerName,
      code,
      fieldType,
      isArray,
      customTypeName,
      packageImports,
      typeImports,
      availableCustomTypes,
      reducerType,
      reducerActions,
      reducerInputFields,
    ],
  );

  const { diagnostics } = useTypeScriptDiagnostics({
    enabled: Boolean(code?.trim()),
    modelKey,
    fullFileContent,
    headerLineCount,
    packageImports: resolvedPackageImports,
    typeImports: resolvedTypeImports,
    availableCustomTypes,
  });

  return (
    <TsDiagnosticsBanner
      diagnostics={diagnostics}
      title="TypeScript Reducer Error"
      headerLineCount={headerLineCount}
      className={className}
    />
  );
};

interface AuthHookTsDiagnosticsBannerProps {
  modelKey: string;
  kind: "endpoint" | "db";
  code: string;
  model?: string;
  className?: string;
}

export const AuthHookTsDiagnosticsBanner: React.FC<AuthHookTsDiagnosticsBannerProps> = ({
  modelKey,
  kind,
  code,
  model,
  className,
}) => {
  const { fullFileContent, headerLineCount } = useMemo(
    () => buildAuthHookFileContent({ kind, code, model }),
    [kind, code, model],
  );

  const { diagnostics } = useTypeScriptDiagnostics({
    enabled: Boolean(code?.trim()),
    modelKey,
    fullFileContent,
    headerLineCount,
  });

  return (
    <TsDiagnosticsBanner
      diagnostics={diagnostics}
      title="TypeScript Hook Error"
      headerLineCount={headerLineCount}
      className={className}
    />
  );
};
