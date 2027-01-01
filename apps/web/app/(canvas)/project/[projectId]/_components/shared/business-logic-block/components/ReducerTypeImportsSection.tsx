"use client";

import React, { useMemo, useState } from "react";
import { Braces, Plus, X, Copy, Check } from "lucide-react";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { toast } from "sonner";
import type { CustomTypeItem, ReducerTypeImport } from "@workspace/canvas";

export interface ReducerTypeImportsSectionProps {
  availableCustomTypes: CustomTypeItem[];
  typeImports: ReducerTypeImport[];
  onChangeTypeImports: (imports: ReducerTypeImport[]) => void;
}

export const ReducerTypeImportsSection: React.FC<
  ReducerTypeImportsSectionProps
> = ({ availableCustomTypes = [], typeImports = [], onChangeTypeImports }) => {
  const [isAdding, setIsAdding] = useState(false);
  const [customTypeNameInput, setCustomTypeNameInput] = useState("");
  const [copied, setCopied] = useState(false);

  const existingNames = useMemo(
    () => new Set((typeImports || []).map((t) => t.name)),
    [typeImports],
  );

  const unselectedCustomTypes = useMemo(
    () =>
      (availableCustomTypes || []).filter(
        (t) => t.name && !existingNames.has(t.name),
      ),
    [availableCustomTypes, existingNames],
  );

  const handleAddType = (item: {
    name: string;
    typesNodeId?: string;
    typesNodeLabel?: string;
  }) => {
    const cleanName = item.name.trim();
    if (!cleanName) return;
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(cleanName)) {
      toast.error(`"${cleanName}" is not a valid TypeScript identifier`);
      return;
    }
    if (existingNames.has(cleanName)) return;

    onChangeTypeImports([
      ...typeImports,
      {
        id: `typeimp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        ...(item.typesNodeId ? { typesNodeId: item.typesNodeId } : {}),
        ...(item.typesNodeLabel ? { typesNodeLabel: item.typesNodeLabel } : {}),
      },
    ]);
  };

  const handleRemoveType = (id: string) => {
    onChangeTypeImports(typeImports.filter((t) => t.id !== id));
  };

  const handleCopyImportLine = () => {
    if (typeImports.length === 0) return;
    const stmt = `import type { ${typeImports.map((t) => t.name).join(", ")} } from "@workspace/types";`;
    navigator.clipboard.writeText(stmt);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-1.5 rounded-md border border-border/60 bg-background/50 p-2">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-[9.5px] text-muted-foreground font-mono flex items-center gap-1.5">
          <Braces className="w-3 h-3 text-violet-500" />
          <span>Type Imports</span>
          {typeImports.length > 0 && (
            <Badge
              variant="secondary"
              className="text-[8.5px] h-4 px-1.5 font-mono"
            >
              {typeImports.length}
            </Badge>
          )}
        </Label>
        <div className="flex items-center gap-1">
          {typeImports.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleCopyImportLine}
              className="h-5 px-1.5 text-[9px] text-muted-foreground hover:text-foreground cursor-pointer"
              title={`Copy import type { ... } from "@workspace/types"`}
            >
              {copied ? (
                <Check className="w-2.5 h-2.5 text-emerald-500" />
              ) : (
                <Copy className="w-2.5 h-2.5" />
              )}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsAdding((prev) => !prev)}
            className="h-5 px-1.5 text-[9px] gap-1 cursor-pointer"
          >
            <Plus className="w-2.5 h-2.5" />
            <span>{isAdding ? "Done" : "Import Type"}</span>
          </Button>
        </div>
      </div>

      {typeImports.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {typeImports.map((imp) => (
            <Badge
              key={imp.id}
              variant="secondary"
              className="text-[9px] h-5 pl-1.5 pr-1 gap-1 font-mono bg-violet-500/10 text-violet-700 dark:text-violet-300 border border-violet-500/20"
              title={`import type { ${imp.name} } from "@workspace/types"`}
            >
              <span>import type &#123; {imp.name} &#125; from &quot;@workspace/types&quot;</span>
              <button
                type="button"
                onClick={() => handleRemoveType(imp.id)}
                className="hover:text-destructive cursor-pointer rounded-sm p-0.5"
                title={`Remove ${imp.name}`}
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </Badge>
          ))}
        </div>
      ) : (
        !isAdding && (
          <p className="text-[9px] text-muted-foreground/75 italic">
            No canvas types imported. Click &quot;Import Type&quot; to bring in TypesNode interfaces.
          </p>
        )
      )}

      {isAdding && (
        <div className="space-y-1.5 pt-1 border-t border-border/50">
          {unselectedCustomTypes.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {unselectedCustomTypes.map((ct) => (
                <button
                  key={ct.id || ct.name}
                  type="button"
                  onClick={() =>
                    handleAddType({
                      name: ct.name,
                      typesNodeId: ct.id,
                    })
                  }
                  className="text-[9px] px-1.5 py-0.5 rounded border border-border/70 bg-muted/40 hover:bg-muted text-foreground font-mono flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Plus className="w-2.5 h-2.5 text-violet-500" />
                  <span>{ct.name}</span>
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1">
            <Input
              value={customTypeNameInput}
              onChange={(e) => setCustomTypeNameInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddType({ name: customTypeNameInput });
                  setCustomTypeNameInput("");
                }
              }}
              placeholder="Or type interface/type name (e.g. ChatMessage)..."
              className="h-6 text-[10px] font-mono px-2"
            />
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                handleAddType({ name: customTypeNameInput });
                setCustomTypeNameInput("");
              }}
              disabled={!customTypeNameInput.trim()}
              className="h-6 px-2 text-[9.5px] cursor-pointer"
            >
              Add
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
