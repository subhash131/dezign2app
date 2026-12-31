import React from "react";
import { Plus, Trash, Braces, ListPlus, Text, X, Sparkles, AlertTriangle, Lock } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import { Schema, Parameter, BackendNode } from "@/types/canvas";
import { generateId, LocalInput, LocalTextarea } from "../backend-nodes/architecture-nodes/common";
import { useBufferedInput } from "@/lib/hooks/useBufferedInput";
import { parseRelaxedJson } from "@/lib/compiler/generators/routeGenerator/jsonInterpolation";
import { TypeCombobox } from "./TypeCombobox";

export type RequestBodyMode = "field_builder" | "raw_json";

interface RequestBodyEditorProps {
  title?: string;
  subtitle?: string;
  badge?: React.ReactNode;
  headerActions?: React.ReactNode;
  mode: RequestBodyMode;
  onModeChange: (mode: RequestBodyMode) => void;
  schema?: Schema;
  onSchemaChange: (schema: Schema) => void;
  allNodes?: BackendNode[];
  onCreateTypeForField?: (field: Parameter) => void;
  lockedFieldIds?: string[];
  hideHeader?: boolean;
  hideAddButton?: boolean;
  className?: string;
}

/**
 * Dual-mode editor for the request body schema or any object schema.
 *
 * - field_builder: structured field rows (name + searchable type combobox with
 *   primitives, custom types, and package types + required toggle + [] array toggle + enum values editor).
 * - raw_json: a JSON textarea escape hatch for complex / nested shapes.
 *   Persists to schema.rawJson.
 */
export const RequestBodyEditor: React.FC<RequestBodyEditorProps> = ({
  title = "Request Body Schema",
  subtitle,
  badge,
  headerActions,
  mode,
  onModeChange,
  schema,
  onSchemaChange,
  allNodes,
  onCreateTypeForField,
  lockedFieldIds = [],
  hideHeader = false,
  hideAddButton = false,
  className,
}) => {
  const safeSchema: Schema = React.useMemo(() => schema || { id: generateId() }, [schema]);
  const fields: Parameter[] = React.useMemo(() => {
    const rawFields = safeSchema.fields || [];
    return rawFields.map((f, idx) => ({
      ...f,
      id: f.id || `f_${idx}_${f.name || generateId()}`,
    }));
  }, [safeSchema]);

  // Local draft state for adding enum values per field
  const [enumInputs, setEnumInputs] = React.useState<Record<string, string>>({});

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

  const toggleArray = (field: Parameter) => {
    const isArr = Boolean(field.isArray || field.type?.endsWith("[]"));
    const base = (field.type || "string").replace(/\[\]$/, "");
    if (isArr) {
      updateField(field.id, { type: base, isArray: false });
    } else {
      updateField(field.id, { type: `${base}[]`, isArray: true });
    }
  };

  const handleTypeChange = (field: Parameter, selectedBase: string) => {
    const isArr = Boolean(field.isArray || field.type?.endsWith("[]"));
    const cleanBase = selectedBase.replace(/\[\]$/, "");
    const newType = isArr ? `${cleanBase}[]` : cleanBase;
    updateField(field.id, {
      type: newType,
      isArray: isArr,
      ...(cleanBase === "enum" && (!field.enumValues || field.enumValues.length === 0)
        ? { enumValues: [] }
        : {}),
    });
  };

  const handleAddEnumValue = (fieldId: string) => {
    const input = (enumInputs[fieldId] || "").trim();
    if (!input) return;
    const parts = input
      .split(",")
      .map((p) => p.trim().replace(/^["']|["']$/g, ""))
      .filter(Boolean);
    if (parts.length === 0) return;

    const targetField = fields.find((f) => f.id === fieldId);
    const currentValues = targetField?.enumValues || [];
    const uniqueNew = parts.filter((p) => !currentValues.includes(p));
    if (uniqueNew.length > 0) {
      updateField(fieldId, { enumValues: [...currentValues, ...uniqueNew] });
    }
    setEnumInputs((prev) => ({ ...prev, [fieldId]: "" }));
  };

  const handleDeleteEnumValue = (fieldId: string, idx: number) => {
    const targetField = fields.find((f) => f.id === fieldId);
    const updated = (targetField?.enumValues || []).filter((_, i) => i !== idx);
    updateField(fieldId, { enumValues: updated });
  };

  // ---- raw-json helpers ------------------------------------------------------
  const [jsonError, setJsonError] = React.useState<string | null>(null);

  const commitRawJson = React.useCallback(
    (val: string) => {
      onSchemaChange({ ...safeSchema, rawJson: val });
      if (!val.trim()) {
        setJsonError(null);
        return;
      }
      const { error } = parseRelaxedJson(val);
      setJsonError(error);
    },
    [safeSchema, onSchemaChange],
  );

  const rawBuffer = useBufferedInput(
    safeSchema.rawJson || "",
    commitRawJson,
    250,
  );

  // ---------------------------------------------------------------------------
  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-xl border bg-card/50 p-4 shadow-sm backdrop-blur-sm",
        className,
      )}
    >
      {/* Header + mode tabs */}
      {!hideHeader && (
        <div className="flex items-center justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {title}
            </span>
            {badge}
          </div>
          {subtitle && (
            <span className="text-[10px] text-muted-foreground/70">
              {subtitle}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {headerActions}
          {/* Tab switcher */}
          <div className="flex items-center gap-0.5 bg-background/60 p-0.5 rounded-lg border border-border/50">
          <button
            type="button"
            onClick={() => onModeChange("field_builder")}
            title="Field Builder"
            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer ${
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
            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer ${
              mode === "raw_json"
                ? "bg-secondary text-foreground shadow-sm font-semibold border border-border/50"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary/40"
            }`}
          >
            <Braces size={12} />
            <span>JSON</span>
          </button>
        </div>
        </div>
      </div>
      )}

      {/* ---- Mode 1: Field Builder ---------------------------------------- */}
      {mode === "field_builder" && (
        <div className="flex flex-col gap-2">
          {fields.length === 0 && (
            <p className="text-[11px] text-muted-foreground/70 italic">
              No fields yet. Add one below.
            </p>
          )}
          {fields.map((f, idx) => {
            const isFieldArray = Boolean(f.isArray || f.type?.endsWith("[]"));
            const baseType = (f.type || "string").replace(/\[\]$/, "");

            const cleanName = (f.name || "").trim().toLowerCase();
            const isDuplicateName = cleanName.length > 0 && (duplicateFieldCounts.get(cleanName) || 0) > 1;
            const isLocked = lockedFieldIds.includes(f.id);

            return (
              <div
                key={f.id || `field_${idx}_${f.name}`}
                className={cn(
                  "flex flex-col gap-2 rounded-lg border bg-background/50 p-2.5 group/f transition-all hover:shadow-sm",
                  isDuplicateName
                    ? "border-destructive/60 bg-destructive/[0.03]"
                    : "hover:border-primary/30",
                )}
              >
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 flex items-center">
                    {isLocked && (
                      <Lock
                        size={11}
                        className="absolute left-2 text-muted-foreground/70 pointer-events-none"
                      />
                    )}
                    <LocalInput
                      className={cn(
                        "h-7 text-xs flex-1 nodrag bg-background font-mono shadow-none focus-visible:ring-1 placeholder:font-sans",
                        isLocked && "pl-6 opacity-80 cursor-not-allowed text-muted-foreground",
                        isDuplicateName
                          ? "border border-destructive text-destructive focus-visible:ring-destructive"
                          : "border-none",
                      )}
                      placeholder="fieldName"
                      value={f.name || ""}
                      disabled={isLocked}
                      readOnly={isLocked}
                      title={isLocked ? "Field name is locked" : undefined}
                      onChange={(e) => {
                        if (!isLocked) updateField(f.id, { name: e.target.value });
                      }}
                      onBlur={(e) => {
                        if (!isLocked) updateField(f.id, { name: e.target.value });
                      }}
                    />
                  </div>

                  {/* Searchable Combobox for Primitives + Custom Types + Package Types */}
                  <TypeCombobox
                    value={baseType}
                    onValueChange={(newBase) => handleTypeChange(f, newBase)}
                    allNodes={allNodes}
                  />

                  {/* Array [] toggle button */}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    title={
                      isFieldArray
                        ? "Array active (click to make single)"
                        : "Single type (click to make array [])"
                    }
                    className={cn(
                      "h-7 px-2.5 font-mono text-xs font-bold nodrag rounded-full transition-all cursor-pointer",
                      isFieldArray
                        ? "bg-primary text-primary-foreground shadow-xs hover:bg-primary/90 ring-1 ring-primary/30"
                        : "bg-secondary/60 text-muted-foreground/80 hover:bg-secondary hover:text-foreground border border-border/40",
                    )}
                    onClick={() => toggleArray(f)}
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

                  {/* toggle description */}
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

                  {!isLocked && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 opacity-0 group-hover/f:opacity-100 text-muted-foreground hover:bg-destructive/10 hover:text-destructive shrink-0 transition-all rounded-full cursor-pointer"
                      onClick={() => removeField(f.id)}
                    >
                      <Trash size={14} />
                    </Button>
                  )}
                </div>

                {/* Inline Enum Values Editor if primitive enum is selected */}
                {baseType === "enum" && (
                  <div className="flex flex-col gap-1.5 px-2.5 py-2 rounded-lg bg-purple-500/5 border border-purple-500/20">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono font-bold text-purple-400 uppercase tracking-wider">
                        Allowed Enum Values:
                      </span>
                      <span className="text-[10px] text-muted-foreground/60 font-mono">
                        {(f.enumValues || []).length} values
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <LocalInput
                        className="h-6 text-xs flex-1 nodrag bg-background font-mono border border-purple-500/30 text-foreground placeholder:text-muted-foreground/50 placeholder:font-sans focus-visible:ring-1 focus-visible:ring-purple-500/30"
                        placeholder="Add value (e.g. ACTIVE, PENDING) and press Enter..."
                        value={enumInputs[f.id] || ""}
                        onChange={(e) =>
                          setEnumInputs((prev) => ({ ...prev, [f.id]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleAddEnumValue(f.id);
                          }
                        }}
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6 shrink-0 bg-purple-500/10 hover:bg-purple-500/20 text-purple-400 cursor-pointer"
                        disabled={!(enumInputs[f.id] || "").trim()}
                        onClick={() => handleAddEnumValue(f.id)}
                      >
                        <Plus size={12} />
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1 min-h-[22px] pt-0.5">
                      {(f.enumValues || []).map((v, idx) => (
                        <span
                          key={`${v}-${idx}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-secondary/80 hover:bg-secondary border border-border/60 text-[11px] font-mono font-medium text-foreground transition-all"
                        >
                          <span>{v}</span>
                          <button
                            type="button"
                            onClick={() => handleDeleteEnumValue(f.id, idx)}
                            className="text-muted-foreground/60 hover:text-destructive p-0.5 rounded transition-colors cursor-pointer"
                            title={`Remove "${v}"`}
                          >
                            <X size={10} />
                          </button>
                        </span>
                      ))}
                      {(!f.enumValues || f.enumValues.length === 0) && (
                        <span className="text-[10px] text-muted-foreground/50 italic">
                          No enum values yet. Enter values above.
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Inline Helper: Nested Object Detected -> Create Type in TypesNode */}
                {baseType === "object" && onCreateTypeForField && (
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25">
                    <div className="flex items-center gap-2 min-w-0">
                      <Sparkles className="size-3.5 text-amber-400 shrink-0" />
                      <div className="flex flex-col min-w-0">
                        <span className="text-[11px] font-medium text-foreground truncate">
                          Nested object detected
                          {f.nestedFields && f.nestedFields.length > 0 && (
                            <span className="text-amber-400/90 font-mono text-[10px] ml-1.5">
                              &#123; {f.nestedFields.map((nf) => nf.name).join(", ")} &#125;
                            </span>
                          )}
                        </span>
                        <span className="text-[10px] text-muted-foreground/80 truncate">
                          Create custom interface in TypesNode for strict typing
                        </span>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-6 px-2 text-[11px] font-medium text-amber-300 bg-amber-500/20 hover:bg-amber-500/30 border-amber-500/40 shrink-0 gap-1 cursor-pointer shadow-xs transition-colors"
                      onClick={() => onCreateTypeForField(f)}
                    >
                      <Plus size={11} className="text-amber-300" />
                      <span>Create Type in TypesNode</span>
                    </Button>
                  </div>
                )}

                {/* Optional description field */}
                {f.description !== undefined && (
                  <div className="relative w-full">
                    <LocalInput
                      className="h-6 text-[10px] pl-2.5 pr-6 w-full nodrag bg-transparent border-none shadow-none text-muted-foreground placeholder:text-muted-foreground/50 focus-visible:ring-0 focus-visible:bg-secondary/30 rounded"
                      placeholder="Add a description..."
                      value={f.description || ""}
                      onChange={(e) =>
                        updateField(f.id, { description: e.target.value })
                      }
                      onBlur={(e) =>
                        updateField(f.id, { description: e.target.value })
                      }
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-5 w-5 absolute right-0.5 top-0.5 text-muted-foreground/40 hover:text-destructive hover:bg-destructive/10 shrink-0 transition-all rounded cursor-pointer"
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

          {!hideAddButton && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-7 text-[10px] gap-1 rounded-full px-3 self-start mt-0.5 cursor-pointer"
              onClick={addField}
            >
              <Plus size={12} /> Add Field
            </Button>
          )}
        </div>
      )}

      {/* ---- Mode 2: Raw JSON --------------------------------------------- */}
      {mode === "raw_json" && (
        <div className="flex flex-col gap-2">
          <LocalTextarea
            className={`min-h-[120px] text-xs font-mono resize-y bg-background focus-visible:ring-1 ${
              jsonError ? "border-destructive focus-visible:ring-destructive" : ""
            }`}
            placeholder={'{ "email": "string", "password": "string" }'}
            value={rawBuffer.value}
            onChange={(e) => rawBuffer.onChange(e.target.value)}
            onBlur={rawBuffer.flush}
          />
          {jsonError && (
            <span className="text-[10px] text-destructive font-mono bg-destructive/10 px-2 py-1 rounded">
              Invalid JSON: {jsonError}
            </span>
          )}
          <span className="text-[10px] text-muted-foreground/70">
            Paste or type a JSON object describing the request body shape.
          </span>
        </div>
      )}
    </div>
  );
};
