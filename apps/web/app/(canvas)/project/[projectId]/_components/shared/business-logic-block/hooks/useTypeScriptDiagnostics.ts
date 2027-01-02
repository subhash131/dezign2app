import { useEffect, useState } from "react";
import {
  useTransformerDiagnosticsStore,
  type TsDiagnosticItem,
} from "@/lib/stores/transformerDiagnosticsStore";
import { checkTypeScriptDiagnostics } from "@/lib/utils/tsDiagnosticsService";
import type {
  CustomTypeItem,
  ReducerTypeImport,
  TransformerPackageImport,
} from "@workspace/canvas";
import type { ImportedTransformerItem } from "../types";

export interface UseTypeScriptDiagnosticsOptions {
  enabled: boolean;
  modelKey: string;
  fullFileContent: string;
  headerLineCount: number;
  nodeId?: string;
  packageImports?: TransformerPackageImport[];
  typeImports?: ReducerTypeImport[];
  availableCustomTypes?: CustomTypeItem[];
  importedTransformers?: ImportedTransformerItem[];
  isDbOp?: boolean;
  debounceMs?: number;
}

export function useTypeScriptDiagnostics({
  enabled,
  modelKey,
  fullFileContent,
  headerLineCount,
  nodeId,
  packageImports,
  typeImports,
  availableCustomTypes,
  importedTransformers,
  isDbOp,
  debounceMs = 450,
}: UseTypeScriptDiagnosticsOptions): {
  diagnostics: TsDiagnosticItem[];
  isChecking: boolean;
} {
  const [diagnostics, setDiagnostics] = useState<TsDiagnosticItem[]>([]);
  const [isChecking, setIsChecking] = useState(false);

  useEffect(() => {
    if (!enabled || !fullFileContent.trim()) {
      setDiagnostics([]);
      setIsChecking(false);
      if (nodeId) {
        useTransformerDiagnosticsStore.getState().setDiagnostics(nodeId, []);
      }
      return;
    }

    let cancelled = false;
    setIsChecking(true);

    const timer = setTimeout(() => {
      checkTypeScriptDiagnostics({
        modelKey,
        fullFileContent,
        headerLineCount,
        packageImports,
        typeImports,
        availableCustomTypes,
        importedTransformers,
        isDbOp,
      })
        .then((items) => {
          if (cancelled) return;
          setDiagnostics(items);
          setIsChecking(false);
          if (nodeId) {
            useTransformerDiagnosticsStore
              .getState()
              .setDiagnostics(nodeId, items);
          }
        })
        .catch(() => {
          if (cancelled) return;
          setIsChecking(false);
        });
    }, debounceMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    enabled,
    modelKey,
    fullFileContent,
    headerLineCount,
    nodeId,
    packageImports,
    typeImports,
    availableCustomTypes,
    importedTransformers,
    isDbOp,
    debounceMs,
  ]);

  return { diagnostics, isChecking };
}

export interface NodeCodeSnippet {
  key: string;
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
 * Validates one or more TypeScript snippets belonging to a single canvas node
 * and stores the combined diagnostics in `useTransformerDiagnosticsStore` under `nodeId`.
 */
export function useNodeCodeDiagnostics(params: {
  nodeId: string;
  snippets: NodeCodeSnippet[];
  debounceMs?: number;
}): TsDiagnosticItem[] {
  const { nodeId, snippets, debounceMs = 800 } = params;
  const serializedKey = snippets
    .map((s) => {
      const typeNames = (s.typeImports || []).map((t) => t.name).join(",");
      const customSig = (s.availableCustomTypes || [])
        .map((ct) => `${ct.name}:${(ct.fields || []).map((f) => `${f.name}:${f.type}:${f.isArray ? "1" : "0"}:${f.required === false ? "?" : ""}`).join(",")}`)
        .join("|");
      return `${s.key}:${s.isTsx ? "tsx" : "ts"}:${typeNames}:${customSig}:${s.extraAmbientDts || ""}:${s.fullFileContent}`;
    })
    .join("\n---\n");

  useEffect(() => {
    if (!nodeId || snippets.length === 0) {
      if (nodeId) {
        useTransformerDiagnosticsStore.getState().setDiagnostics(nodeId, []);
      }
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      Promise.all(
        snippets.map((s) =>
          checkTypeScriptDiagnostics({
            modelKey: `${nodeId}-${s.key}`,
            fullFileContent: s.fullFileContent,
            headerLineCount: s.headerLineCount,
            packageImports: s.packageImports,
            typeImports: s.typeImports,
            availableCustomTypes: s.availableCustomTypes,
            importedTransformers: s.importedTransformers,
            isDbOp: s.isDbOp,
            isTsx: s.isTsx,
            extraAmbientDts: s.extraAmbientDts,
          })
            .then((items) => items.map((item) => ({ ...item, snippetKey: s.key })))
            .catch(() => [] as TsDiagnosticItem[]),
        ),
      ).then((allLists) => {
        if (cancelled) return;
        const merged = allLists.flat();
        useTransformerDiagnosticsStore.getState().setDiagnostics(nodeId, merged);
      });
    }, debounceMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [nodeId, serializedKey, debounceMs]);

  return useTransformerDiagnosticsStore(
    (s) => s.diagnosticsByNodeId[nodeId] ?? EMPTY_ITEMS,
  );
}

const EMPTY_ITEMS: TsDiagnosticItem[] = [];
