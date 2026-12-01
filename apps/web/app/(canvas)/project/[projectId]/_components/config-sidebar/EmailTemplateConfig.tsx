import React, { useMemo, useRef, useState } from "react";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  LocalInput,
  LocalTextarea,
} from "../backend-nodes/graph-nodes/common/LocalInput";
import { Label } from "@workspace/ui/components/label";
import { Button } from "@workspace/ui/components/button";
import { Switch } from "@workspace/ui/components/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  extractEmailTemplateVariables,
  type EmailTemplateConfig as EmailTemplateItem,
  type EmailTemplateVariable,
} from "@workspace/canvas";
import { Braces, Mail, Plus, RefreshCw, Sparkles, Trash } from "lucide-react";

function interpolatePreview(
  template: string,
  variables: EmailTemplateVariable[],
): string {
  const map = new Map<string, string>();
  variables.forEach((v) => {
    map.set(
      v.name,
      v.defaultValue !== undefined && v.defaultValue !== ""
        ? v.defaultValue
        : `[${v.name}]`,
    );
  });
  return template.replace(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g, (_m, key: string) => {
    return map.get(key) ?? `[${key}]`;
  });
}

export const EmailTemplateConfig = ({
  id,
  nodeId,
}: {
  id: string;
  nodeId: string;
}) => {
  const node = useBackendCanvasStore((s) => s.nodes.find((n) => n.id === nodeId));
  const updateNode = useBackendCanvasStore((s) => s.updateNode);

  const [activeField, setActiveField] = useState<"subject" | "html" | "text">("html");
  const subjectRef = useRef<HTMLInputElement>(null);
  const htmlRef = useRef<HTMLTextAreaElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const templates: EmailTemplateItem[] = node?.data?.templates || [];
  const template = templates.find((t) => t.id === id);

  const variables = useMemo(
    () => (template ? template.variables || extractEmailTemplateVariables(template) : []),
    [template],
  );

  if (!node || !template) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        Email template not found.
      </div>
    );
  }

  const updateTemplate = (patch: Partial<EmailTemplateItem>) => {
    const nextTemplates = templates.map((t) =>
      t.id === id ? { ...t, ...patch } : t,
    );
    updateNode(nodeId, {
      data: {
        ...node.data,
        templates: nextTemplates,
      },
    });
  };

  const updateVariables = (nextVars: EmailTemplateVariable[]) => {
    updateTemplate({ variables: nextVars });
  };

  const handleAddVariable = () => {
    const idx = variables.length + 1;
    let candidate = idx === 1 ? "name" : `param${idx}`;
    const used = new Set(variables.map((v) => v.name));
    let n = idx;
    while (used.has(candidate)) {
      n += 1;
      candidate = `param${n}`;
    }
    updateVariables([
      ...variables,
      { name: candidate, type: "string", required: true, defaultValue: "" },
    ]);
  };

  const handleUpdateVariable = (
    idx: number,
    patch: Partial<EmailTemplateVariable>,
  ) => {
    updateVariables(
      variables.map((v, i) => (i === idx ? { ...v, ...patch } : v)),
    );
  };

  const handleDeleteVariable = (idx: number) => {
    updateVariables(variables.filter((_, i) => i !== idx));
  };

  const handleSyncFromPlaceholders = () => {
    const synced = extractEmailTemplateVariables({
      ...template,
      variables,
    });
    updateVariables(synced);
  };

  const insertPlaceholder = (varName: string) => {
    const token = `{{${varName}}}`;
    const el =
      activeField === "subject"
        ? subjectRef.current
        : activeField === "text"
          ? textRef.current
          : htmlRef.current;
    const currentValue =
      activeField === "subject"
        ? template.subject || ""
        : activeField === "text"
          ? template.text || ""
          : template.html || "";

    const baseValue = el?.value ?? currentValue;

    if (el && typeof el.selectionStart === "number" && typeof el.selectionEnd === "number") {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next =
        baseValue.slice(0, start) + token + baseValue.slice(end);
      updateTemplate({ [activeField]: next });
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start + token.length, start + token.length);
      });
    } else {
      updateTemplate({ [activeField]: `${baseValue}${token}` });
    }
  };

  const signature = `${template.name || "template"}(${variables
    .map((v) => `${v.name}${v.required === false ? "?" : ""}: ${v.type}`)
    .join(", ")})`;

  return (
    <div className="flex flex-col gap-6 mt-4 pb-12 text-foreground">
      {/* Header */}
      <div className="flex flex-col gap-2 border-b border-border/50 pb-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 bg-sky-500/15 text-sky-600 dark:text-sky-400 rounded border border-sky-500/30 shadow-sm flex items-center gap-1 shrink-0">
              <Mail className="w-3.5 h-3.5" /> EMAIL TEMPLATE
            </span>
            <span className="text-lg font-semibold font-mono tracking-tight truncate">
              {template.name || "untitled"}
            </span>
          </div>
          <Select
            value={template.mode || "html"}
            onValueChange={(val: "html" | "react") =>
              updateTemplate({ mode: val })
            }
          >
            <SelectTrigger className="h-7 w-24 text-xs shrink-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="html">HTML</SelectItem>
              <SelectItem value="react">React</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="px-2.5 py-1.5 rounded-md bg-muted/40 border border-border/50 font-mono text-[11px] text-sky-600 dark:text-sky-400 truncate">
          {signature}
        </div>
      </div>

      {/* Template Name */}
      <div className="flex flex-col gap-1.5">
        <Label className="text-xs font-semibold">Function / Template Name</Label>
        <LocalInput
          className="h-8 text-xs font-mono"
          placeholder="welcome"
          value={template.name}
          onChange={(e) =>
            updateTemplate({ name: e.target.value.replace(/\s+/g, "_") })
          }
        />
      </div>

      {/* Input Variables (Function Parameters) */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs font-semibold flex items-center gap-1.5">
            <Braces className="w-3.5 h-3.5 text-sky-500" /> Input Variables ({variables.length})
          </Label>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 text-[11px] gap-1 text-muted-foreground hover:text-foreground"
              onClick={handleSyncFromPlaceholders}
              title="Detect {{variable}} placeholders from Subject, HTML, and Text"
            >
              <RefreshCw className="w-3 h-3" /> Sync &#123;&#123;vars&#125;&#125;
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs gap-1"
              onClick={handleAddVariable}
            >
              <Plus className="w-3.5 h-3.5" /> Add Variable
            </Button>
          </div>
        </div>

        {variables.length === 0 ? (
          <div className="p-3 rounded-lg border border-dashed border-border/60 text-center text-[11px] text-muted-foreground">
            No input variables defined yet. Add variables to pass dynamic inputs like <code className="font-mono">{"{{name}}"}</code> into this template.
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {variables.map((v, idx) => (
              <div
                key={`${idx}-${v.name}`}
                className="p-2.5 rounded-lg border border-border/50 bg-muted/15 flex flex-col gap-2"
              >
                <div className="flex items-center gap-1.5">
                  <LocalInput
                    className="h-7 text-xs font-mono flex-1"
                    placeholder="varName"
                    value={v.name}
                    onChange={(e) =>
                      handleUpdateVariable(idx, {
                        name: e.target.value.replace(/[^a-zA-Z0-9_]/g, ""),
                      })
                    }
                  />
                  <Select
                    value={v.type}
                    onValueChange={(val: "string" | "number" | "boolean") =>
                      handleUpdateVariable(idx, { type: val })
                    }
                  >
                    <SelectTrigger className="h-7 w-24 text-[11px] font-mono">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="string">string</SelectItem>
                      <SelectItem value="number">number</SelectItem>
                      <SelectItem value="boolean">boolean</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 text-muted-foreground hover:text-destructive shrink-0"
                    onClick={() => handleDeleteVariable(idx)}
                    title="Delete variable"
                  >
                    <Trash className="w-3.5 h-3.5" />
                  </Button>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <LocalInput
                    className="h-7 text-xs font-mono flex-1"
                    placeholder="Default value (optional)"
                    value={v.defaultValue || ""}
                    onChange={(e) =>
                      handleUpdateVariable(idx, { defaultValue: e.target.value })
                    }
                  />
                  <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground shrink-0">
                    <span>Required</span>
                    <Switch
                      checked={v.required !== false}
                      onCheckedChange={(checked) =>
                        handleUpdateVariable(idx, { required: checked })
                      }
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Variable Insertion Bar */}
      {variables.length > 0 && (
        <div className="flex flex-col gap-1.5 p-2.5 rounded-lg border border-sky-500/20 bg-sky-500/[0.04]">
          <span className="text-[10px] font-medium text-muted-foreground flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-sky-500" />
            Click a variable to insert into{" "}
            <span className="font-mono font-semibold text-foreground">
              {activeField}
            </span>
          </span>
          <div className="flex flex-wrap gap-1.5">
            {variables
              .filter((v) => v.name)
              .map((v) => (
                <button
                  key={v.name}
                  type="button"
                  onClick={() => insertPlaceholder(v.name)}
                  className="px-2 py-0.5 rounded text-[10.5px] font-mono bg-sky-500/15 hover:bg-sky-500/25 text-sky-600 dark:text-sky-400 border border-sky-500/30 transition-colors cursor-pointer"
                >
                  {`{{${v.name}}}`}
                </button>
              ))}
          </div>
        </div>
      )}

      {/* Template Body */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">Subject</Label>
          <LocalInput
            ref={subjectRef}
            className="h-8 text-xs"
            placeholder="Welcome to {{appName}}"
            value={template.subject || ""}
            onFocus={() => setActiveField("subject")}
            onChange={(e) => updateTemplate({ subject: e.target.value })}
          />
        </div>

        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">
            {template.mode === "react" ? "React Email / HTML Body" : "HTML Body"}
          </Label>
          <LocalTextarea
            ref={htmlRef}
            className="min-h-[120px] text-xs font-mono"
            placeholder="<h1>Welcome, {{name}}!</h1>"
            value={template.html || ""}
            onFocus={() => setActiveField("html")}
            onChange={(e) => updateTemplate({ html: e.target.value })}
          />
        </div>

        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">Plain Text Fallback</Label>
          <LocalTextarea
            ref={textRef}
            className="min-h-[70px] text-xs font-mono"
            placeholder="Welcome, {{name}}!"
            value={template.text || ""}
            onFocus={() => setActiveField("text")}
            onChange={(e) => updateTemplate({ text: e.target.value })}
          />
        </div>
      </div>

      {/* Rendered Output Preview */}
      <div className="flex flex-col gap-2 p-3 rounded-lg border border-border/50 bg-muted/20">
        <Label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
          Preview Output
        </Label>
        <div className="text-xs font-medium">
          <span className="text-muted-foreground">Subject: </span>
          {interpolatePreview(template.subject || "", variables)}
        </div>
        <div className="text-[11px] font-mono text-muted-foreground whitespace-pre-wrap break-words border-t border-border/40 pt-2">
          {interpolatePreview(template.html || template.text || "", variables)}
        </div>
      </div>
    </div>
  );
};
