"use client";

import React, { useMemo, useState } from "react";
import { Braces, ChevronDown, ChevronRight, ListPlus, Lock } from "lucide-react";
import {
  RequestBodyEditor,
  type RequestBodyMode,
} from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/RequestBodyEditor";
import type { Parameter, Schema } from "@/types/canvas";

export interface ReducerInputFieldItem {
  name: string;
  type: string;
  required?: boolean;
}

interface ReducerInputFieldsSectionProps {
  variableType: string;
  actions?: string[];
  onActionsChange?: (nextActions: string[]) => void;
  fields: ReducerInputFieldItem[];
  onChange: (nextFields: ReducerInputFieldItem[]) => void;
  className?: string;
}

export const ReducerInputFieldsSection: React.FC<
  ReducerInputFieldsSectionProps
> = ({
  variableType,
  actions = [],
  onActionsChange,
  fields,
  onChange,
  className = "",
}) => {
  const [expanded, setExpanded] = useState(fields.length > 0);
  const [mode, setMode] = useState<RequestBodyMode>("field_builder");
  const [rawJson, setRawJson] = useState("");
  const safeType = variableType || "string";

  const actionSchemaFields: Parameter[] = useMemo(
    () => [
      {
        id: "reducer-action",
        name: "action",
        type: "enum",
        enumValues: actions,
        required: false,
      },
    ],
    [actions],
  );

  const payloadSchemaFields: Parameter[] = useMemo(() => {
    const baseIsArray = safeType.endsWith("[]");
    const baseType = baseIsArray ? safeType.slice(0, -2) : safeType;

    const valueField: Parameter = {
      id: "reducer-value",
      name: "value",
      type: baseType,
      isArray: baseIsArray,
      required: false,
    };

    const extraFields: Parameter[] = fields.map((f, idx) => {
      const fIsArray = (f.type || "").endsWith("[]");
      const fBase = fIsArray ? f.type.slice(0, -2) : f.type || "string";
      return {
        id: `reducer-extra-${idx}`,
        name: f.name,
        type: fBase,
        isArray: fIsArray,
        required: Boolean(f.required),
      };
    });

    return [valueField, ...extraFields];
  }, [fields, safeType]);

  const handleActionSchemaChange = (nextSchema: Schema) => {
    setRawJson(nextSchema.rawJson || "");
    const nextFields = nextSchema.fields || [];
    const actionRow = nextFields.find(
      (f) => f.id === "reducer-action" || f.name?.trim() === "action",
    );
    if (onActionsChange && actionRow) {
      onActionsChange(actionRow.enumValues || []);
    }
  };

  const handlePayloadSchemaChange = (nextSchema: Schema) => {
    setRawJson(nextSchema.rawJson || "");
    const nextFields = nextSchema.fields || [];

    const extraRows = nextFields.filter(
      (f) =>
        f.id !== "reducer-value" &&
        f.name?.trim() !== "value",
    );
    onChange(
      extraRows.map((f) => ({
        name: f.name || "",
        type: f.isArray ? `${f.type || "string"}[]` : f.type || "string",
        required: Boolean(f.required),
      })),
    );
  };

  return (
    <div
      className={`flex flex-col rounded-md border border-border/60 bg-background/50 overflow-hidden shrink-0 ${className}`}
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex items-center justify-between w-full min-h-[42px] px-3 py-2.5 bg-muted/20 text-[11px] font-mono font-semibold text-foreground/90 hover:text-foreground hover:bg-muted/30 transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-2 truncate">
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          )}
          <span>Next / Action Input Schema</span>
          <span className="text-[10px] font-normal text-muted-foreground ml-1 truncate">
            flat {safeType} | &#123; action, payload: &#123; value{fields.length > 0 ? `, +${fields.length}` : ""} &#125; &#125;
          </span>
        </span>
      </button>

      {expanded && (
        <div className="p-2 border-t border-border/40">
          <div className="flex flex-col gap-3 rounded-xl border bg-card/50 p-4 shadow-sm backdrop-blur-sm">
            {/* Header + mode tabs */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Next Input Schema
                </span>
                <span className="text-[10px] text-muted-foreground/70">
                  {`next accepts flat ${safeType} or { action, payload }`}
                </span>
              </div>

              <div className="flex items-center gap-0.5 bg-background/60 p-0.5 rounded-lg border border-border/50">
                <button
                  type="button"
                  onClick={() => setMode("field_builder")}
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
                  onClick={() => setMode("raw_json")}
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

            {mode === "field_builder" ? (
              <div className="flex flex-col gap-3">
                {/* Action Field (uneditable name) */}
                <RequestBodyEditor
                  mode="field_builder"
                  onModeChange={setMode}
                  schema={{
                    id: "reducer-action-schema",
                    fields: actionSchemaFields,
                    rawJson,
                  }}
                  onSchemaChange={handleActionSchemaChange}
                  lockedFieldIds={["reducer-action"]}
                  hideHeader
                  hideAddButton
                  className="border-0 bg-transparent p-0 shadow-none backdrop-blur-none"
                />

                {/* Payload Object Section */}
                <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/40 p-2.5">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-foreground/90">
                        <Lock size={11} className="text-muted-foreground/70" />
                        payload
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-secondary/80 text-muted-foreground border border-border/50">
                        object
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-muted-foreground/70">
                      next.payload.value, next.payload.*
                    </span>
                  </div>

                  <RequestBodyEditor
                    mode="field_builder"
                    onModeChange={setMode}
                    schema={{
                      id: "reducer-payload-schema",
                      fields: payloadSchemaFields,
                      rawJson,
                    }}
                    onSchemaChange={handlePayloadSchemaChange}
                    lockedFieldIds={["reducer-value"]}
                    hideHeader
                    className="border-0 bg-transparent p-0 shadow-none backdrop-blur-none"
                  />
                </div>
              </div>
            ) : (
              <RequestBodyEditor
                mode="raw_json"
                onModeChange={setMode}
                schema={{
                  id: "reducer-next-schema",
                  fields: [...actionSchemaFields, ...payloadSchemaFields],
                  rawJson,
                }}
                onSchemaChange={handlePayloadSchemaChange}
                hideHeader
                className="border-0 bg-transparent p-0 shadow-none backdrop-blur-none"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
