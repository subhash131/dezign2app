import { useEffect, useState } from "react";
import {
  useTransformerDiagnosticsStore,
  type TsDiagnosticItem,
} from "@/lib/stores/transformerDiagnosticsStore";
import { checkTypeScriptDiagnostics } from "@/lib/utils/tsDiagnosticsService";
import type { TransformerPackageImport } from "@workspace/canvas";
import type { ImportedTransformerItem } from "../types";

export interface UseTypeScriptDiagnosticsOptions {
  enabled: boolean;
  modelKey: string;
  fullFileContent: string;
  headerLineCount: number;
  nodeId?: string;
  packageImports?: TransformerPackageImport[];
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
    importedTransformers,
    isDbOp,
    debounceMs,
  ]);

  return { diagnostics, isChecking };
}
