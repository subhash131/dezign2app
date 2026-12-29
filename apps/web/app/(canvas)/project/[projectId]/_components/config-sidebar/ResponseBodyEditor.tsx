import React from "react";
import { Plus, Trash, Braces, ListPlus, Text, Code, X, AlertTriangle } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Schema, Parameter, BackendNode } from "@/types/canvas";
import { TypeCombobox } from "./TypeCombobox";
import { cn } from "@workspace/ui/lib/utils";
import { generateId, LocalInput, LocalTextarea } from "../backend-nodes/architecture-nodes/common";
import { parseRelaxedJson } from "@/lib/compiler/generators/routeGenerator/jsonInterpolation";

export type ResponseBodyMode = "field_builder" | "raw_json" | "custom_expression";

interface ResponseBodyEditorProps {
  mode?: ResponseBodyMode;
  onModeChange: (mode: ResponseBodyMode) => void;
  schema?: Schema;
  onSchemaChange: (schema: Schema) => void;
  expression?: string;
  onExpressionChange?: (expr: string) => void;
  availableTableNodes?: { id: string; label: string }[];
  allNodes?: BackendNode[];
}

/**
 * Unified editor for the response body schema, matching the RequestBodyEditor design.
 *
 * Modes:
 * - field_builder: structured field rows (name + type + required toggle + optional DB entity types).
 * - raw_json: raw JSON textarea for quick JSON payloads.
 * - custom_expression: custom variable or JS object expression (e.g. `dbResult`, `createdUser`).
 */
export const ResponseBodyEditor: React.FC<ResponseBodyEditorProps> = ({
  mode = "field_builder",
  onModeChange,
  schema,
  onSchemaChange,
  expression = "",
  onExpressionChange,
  availableTableNodes = [],
  allNodes,
}) => {
  // ---- shared helpers --------------------------------------------------------
  const safeSchema: Schema = schema || { id: generateId() };
  const fields: Parameter[] = (safeSchema.fields as Parameter[]) || [];

  // Compute duplicate field name counts
  const duplicateFieldCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    fields.forEach((f) => {
      const name = (f.name || "").trim().toLowerCase();
      if (name) {
        counts.set(name, (counts.get(name) || 0) + 1);
      }
    });
    return counts;
  }, [fields]);

  // ---- field-builder helpers -------------------------------------------------
  const addField = () => {
    const existingNames = new Set(
      fields.map((f) => (f.name || "").trim().toLowerCase()).filter(Boolean),
    );
    let idx = fields.length + 1;
    while (existingNames.has(`field_${idx}`.toLowerCase())) {
      idx++;
    }
    onSchemaChange({
      ...safeSchema,
      fields: [
        ...fields,
        { id: generateId(), name: `field_${idx}`, type: "string", required: true },
      ],
    });
  };

  const updateField = (id: string, changes: Partial<Parameter>) => {
    onSchemaChange({
      ...safeSchema,
      fields: fields.map((f) => (f.id === id ? { ...f, ...changes } : f)),
    });
  };

  const removeField = (id: string) => {
    onSchemaChange({
      ...safeSchema,
      fields: fields.filter((f) => f.id !== id),
    });
  };

  // ---- raw-json helpers ------------------------------------------------------
  const [rawInput, setRawInput] = React.useState<string | undefined>(undefined);
  const [jsonError, setJsonError] = React.useState<string | null>(null);

  const handleRawChange = (val: string) => {
    setRawInput(val);
    onSchemaChange({ ...safeSchema, rawJson: val });
    if (!val.trim()) { setJsonError(null); return; }
    const { error } = parseRelaxedJson(val);
    setJsonError(error);
  };

  // Reset local raw state when mode changes
  const prevModeRef = React.useRef(mode);
  if (prevModeRef.current !== mode) {
    prevModeRef.current = mode;
    setRawInput(undefined);
    setJsonError(null);
  }

  // ---------------------------------------------------------------------------
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card/50 p-4 shadow-sm backdrop-blur-sm">
      {/* Header + mode tabs */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Response Body Schema
        </span>

        {/* Tab switcher */}
        <div className="flex items-center gap-0.5 bg-background/60 p-0.5 rounded-lg border border-border/50">
          <button
            type="button"
            onClick={() => onModeChange("field_builder")}
            title="Field Builder"
            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-all ${
              mode === "field_builder"
                ? "bg-secondary text-foreground shadow-sm font-semibold border border-border/50"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary/40"
            }`}
          >
            <ListPlus size={12} />
            <span>Fields</span>
          </button>

          <button
            type="button"
            onClick={() => onModeChange("raw_json")}
            title="Raw JSON"
            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-all ${
              mode === "raw_json"
                ? "bg-secondary text-foreground shadow-sm font-semibold border border-border/50"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary/40"
            }`}
          >
            <Braces size={12} />
            <span>JSON</span>
          </button>

          <button
            type="button"
            onClick={() => onModeChange("custom_expression")}
            title="Custom Expression"
            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-all ${
              mode === "custom_expression"
                ? "bg-secondary text-foreground shadow-sm font-semibold border border-border/50"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary/40"
            }`}
          >
            <Code size={12} />
            <span>Expression</span>
          </button>
        </div>
      </div>

      {/* ---- Mode 1: Field Builder ---------------------------------------- */}
      {mode === "field_builder" && (
        <div className="flex flex-col gap-2">
          {fields.length === 0 && (
            <p className="text-[11px] text-muted-foreground/70 italic">
              No response fields defined. Add one below.
            </p>
          )}
          {fields.map((f) => {
            const cleanName = (f.name || "").trim().toLowerCase();
            const isDuplicateName = cleanName.length > 0 && (duplicateFieldCounts.get(cleanName) || 0) > 1;

            return (
              <div
                key={f.id}
                className={cn(
                  "flex flex-col gap-1.5 rounded-lg border bg-background/50 p-2.5 group/f transition-all hover:shadow-sm",
                  isDuplicateName
                    ? "border-destructive/60 bg-destructive/[0.03]"
                    : "hover:border-primary/30",
                )}
              >
                <div className="flex items-center gap-2">
                  <LocalInput
                    className={cn(
                      "h-7 text-xs flex-1 nodrag bg-background font-mono shadow-none focus-visible:ring-1 placeholder:font-sans",
                      isDuplicateName
                        ? "border border-destructive text-destructive focus-visible:ring-destructive"
                        : "border-none",
                    )}
                    placeholder="fieldName (e.g. data)"
                    value={f.name || ""}
                    onBlur={(e) => updateField(f.id, { name: e.target.value })}
                  />
                <TypeCombobox
                  value={f.type || "string"}
                  onValueChange={(v) => {
                    const updates: Partial<Parameter> = { type: v };
                    if (v === "enum" && (!f.enumValues || f.enumValues.length === 0)) {
                      updates.enumValues = [];
                    }
                    updateField(f.id, updates);
                  }}
                  allNodes={allNodes}
                  includeDatabaseTables={true}
                  className="w-[140px]"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  title={
                    f.isArray
                      ? "Array type active (click to make single)"
                      : "Single type (click to make array [])"
                  }
                  className={cn(
                    "h-7 px-2 font-mono text-xs font-bold nodrag rounded transition-all cursor-pointer",
                    f.isArray
                      ? "bg-primary text-primary-foreground shadow-xs hover:bg-primary/90 ring-1 ring-primary/30"
                      : "bg-secondary/60 text-muted-foreground/80 hover:bg-secondary hover:text-foreground border border-border/40",
                  )}
                  onClick={() => updateField(f.id, { isArray: !f.isArray })}
                >
                  []
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={`h-7 px-2.5 text-[10px] nodrag rounded-full transition-colors ${
                    f.required
                      ? "text-primary font-bold bg-primary/10 hover:bg-primary/20"
                      : "text-muted-foreground bg-secondary/50 hover:bg-secondary"
                  }`}
                  onClick={() => updateField(f.id, { required: !f.required })}
                >
                  {f.required ? "REQUIRED" : "OPTIONAL"}
                </Button>
                {f.description === undefined && (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    title="Add description"
                    className="h-7 w-7 opacity-0 group-hover/f:opacity-100 text-muted-foreground hover:bg-secondary shrink-0 transition-all rounded-full"
                    onClick={() => updateField(f.id, { description: "" })}
                  >
                    <Text size={13} />
                  </Button>
                )}
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7 opacity-0 group-hover/f:opacity-100 text-muted-foreground hover:bg-destructive/10 hover:text-destructive shrink-0 transition-all rounded-full"
                  onClick={() => removeField(f.id)}
                >
                  <Trash size={14} />
                </Button>
              </div>

              {/* Inline enum values manager if type === 'enum' */}
              {f.type === "enum" && (
                <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-md bg-secondary/30 border border-border/40 text-xs">
                  <span className="text-[10px] uppercase font-semibold text-muted-foreground">Values:</span>
                  {(f.enumValues || []).map((val, valIdx) => (
                    <span
                      key={valIdx}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-secondary font-mono text-[11px] border border-border/50"
                    >
                      {val}
                      <button
                        type="button"
                        className="hover:text-destructive text-muted-foreground transition-colors"
                        onClick={() => {
                          const next = (f.enumValues || []).filter((_, i) => i !== valIdx);
                          updateField(f.id, { enumValues: next });
                        }}
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                  <Input
                    placeholder="Add value (press Enter)..."
                    className="h-6 w-36 text-xs bg-background/80"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        const val = e.currentTarget.value.trim().replace(/^["']|["']$/g, "");
                        if (val && !(f.enumValues || []).includes(val)) {
                          updateField(f.id, {
                            enumValues: [...(f.enumValues || []), val],
                          });
                          e.currentTarget.value = "";
                        }
                      }
                    }}
                  />
                </div>
              )}
              {f.description !== undefined && (
                <div className="relative w-full">
                  <LocalInput
                    className="h-6 text-[10px] pl-2.5 pr-6 w-full nodrag bg-transparent border-none shadow-none text-muted-foreground placeholder:text-muted-foreground/50 focus-visible:ring-0 focus-visible:bg-secondary/30 rounded"
                    placeholder="Add a description..."
                    value={f.description || ""}
                    onBlur={(e) => updateField(f.id, { description: e.target.value })}
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-5 w-5 absolute right-0.5 top-0.5 text-muted-foreground/40 hover:text-destructive hover:bg-destructive/10 shrink-0 transition-all rounded"
                    onClick={() => updateField(f.id, { description: undefined })}
                  >
                    <Trash size={10} />
                  </Button>
                </div>
              )}

              {isDuplicateName && (
                <div className="flex items-center gap-1 text-[10px] text-destructive font-medium px-1">
                  <AlertTriangle size={10} className="shrink-0" />
                  <span>Duplicate field name &quot;{f.name?.trim()}&quot;: schema field names must be unique.</span>
                </div>
              )}
            </div>
          );
        })}

          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-7 text-[10px] gap-1 rounded-full px-3 self-start mt-0.5"
            onClick={addField}
          >
            <Plus size={12} /> Add Field
          </Button>
        </div>
      )}

      {/* ---- Mode 2: Raw JSON --------------------------------------------- */}
      {mode === "raw_json" && (
        <div className="flex flex-col gap-2">
          <LocalTextarea
            className={`min-h-[120px] text-xs font-mono resize-y bg-background focus-visible:ring-1 ${
              jsonError ? "border-destructive focus-visible:ring-destructive" : ""
            }`}
            placeholder={'{ "success": true, "data": {} }'}
            value={rawInput !== undefined ? rawInput : safeSchema.rawJson || ""}
            onChange={(e) => handleRawChange(e.target.value)}
          />
          {jsonError && (
            <span className="text-[10px] text-destructive font-mono bg-destructive/10 px-2 py-1 rounded">
              Invalid JSON: {jsonError}
            </span>
          )}
          <span className="text-[10px] text-muted-foreground/70">
            Type or paste a JSON object describing the response body structure.
          </span>
        </div>
      )}

      {/* ---- Mode 3: Custom Expression ------------------------------------ */}
      {mode === "custom_expression" && (
        <div className="flex flex-col gap-2">
          <Label className="text-[11px] font-semibold text-muted-foreground">
            Custom Variable / Expression
          </Label>
          <Input
            className="bg-background font-mono text-xs"
            placeholder="e.g. result, dbData, or { success: true, user }"
            value={expression}
            onChange={(e) => onExpressionChange?.(e.target.value)}
          />
          <span className="text-[10px] text-muted-foreground/70">
            Specify a custom variable or JS object expression to return directly in <code>res.json(...)</code>.
          </span>
        </div>
      )}
    </div>
  );
};
