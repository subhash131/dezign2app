import React, { useEffect, useMemo, useRef, useState } from "react";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  LocalInput,
  LocalTextarea,
} from "../backend-nodes/graph-nodes/common/LocalInput";
import { Input } from "@workspace/ui/components/input";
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

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function interpolatePreview(
  template: string,
  variables: EmailTemplateVariable[],
  overrides: Record<string, string> = {},
  escapeValues = false,
): string {
  const map = new Map<string, string>();
  variables.forEach((v) => {
    const override = overrides[v.name];
    const resolved =
      override !== undefined && override !== ""
        ? override
        : v.defaultValue !== undefined && v.defaultValue !== ""
          ? v.defaultValue
          : `[${v.name}]`;
    map.set(v.name, resolved);
  });
  return template.replace(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g, (_m, key: string) => {
    const override = overrides[key];
    const val =
      map.get(key) ??
      (override !== undefined && override !== "" ? override : `[${key}]`);
    return escapeValues ? escapeHtml(val) : val;
  });
}

function sanitizeEmailPreviewHtml(htmlBody: string): string {
  if (typeof DOMParser === "undefined") {
    return escapeHtml(htmlBody);
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlBody, "text/html");
  const blockedTags = new Set([
    "SCRIPT",
    "IFRAME",
    "OBJECT",
    "EMBED",
    "LINK",
    "META",
    "STYLE",
    "BASE",
    "FORM",
  ]);

  const cleanNode = (node: Element) => {
    const children = Array.from(node.children);
    for (const child of children) {
      if (blockedTags.has(child.tagName)) {
        child.remove();
        continue;
      }
      for (const attr of Array.from(child.attributes)) {
        const attrName = attr.name.toLowerCase();
        const attrVal = attr.value.trim().toLowerCase();
        if (
          attrName.startsWith("on") ||
          ((attrName === "href" || attrName === "src") &&
            (attrVal.startsWith("javascript:") || attrVal.startsWith("data:text/html")))
        ) {
          child.removeAttribute(attr.name);
        }
      }
      cleanNode(child);
    }
  };

  cleanNode(doc.body);
  return doc.body.innerHTML;
}

type EmailHeaderFieldKey = "to" | "cc" | "bcc" | "replyTo" | "from";
type HeaderMappingMode = "inline" | "input";

const SINGLE_VAR_PATTERN = /^\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}$/;

function extractSingleTemplateVar(value?: string): string | null {
  if (!value) return null;
  const match = SINGLE_VAR_PATTERN.exec(value.trim());
  return match?.[1] || null;
}

export const EmailTemplateConfig = ({
  id,
  nodeId,
}: {
  id: string;
  nodeId: string;
}) => {
  const template = useBackendCanvasStore((s) =>
    s.nodes
      .find((n) => n.id === nodeId)
      ?.data?.templates?.find((t) => t.id === id),
  );
  const defaultFromEmail = useBackendCanvasStore(
    (s) => s.nodes.find((n) => n.id === nodeId)?.data?.defaultFromEmail,
  );
  const updateNode = useBackendCanvasStore((s) => s.updateNode);

  const [activeField, setActiveField] = useState<
    EmailHeaderFieldKey | "subject" | "html" | "text"
  >("html");
  const [headerModes, setHeaderModes] = useState<
    Partial<Record<EmailHeaderFieldKey, HeaderMappingMode>>
  >({});
  const [previewValues, setPreviewValues] = useState<Record<string, string>>({});
  const toRef = useRef<HTMLInputElement>(null);
  const ccRef = useRef<HTMLInputElement>(null);
  const bccRef = useRef<HTMLInputElement>(null);
  const replyToRef = useRef<HTMLInputElement>(null);
  const fromRef = useRef<HTMLInputElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const htmlRef = useRef<HTMLTextAreaElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setPreviewValues({});
    setHeaderModes({});
  }, [id]);

  const variables = useMemo(
    () => (template ? template.variables || extractEmailTemplateVariables(template) : []),
    [template],
  );

  if (!template) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        Email template not found.
      </div>
    );
  }

  const updateTemplate = (patch: Partial<EmailTemplateItem>) => {
    const currentNode = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === nodeId);
    if (!currentNode) return;
    const currentTemplates: EmailTemplateItem[] =
      currentNode.data?.templates || [];
    const nextTemplates = currentTemplates.map((t) =>
      t.id === id ? { ...t, ...patch } : t,
    );
    updateNode(nodeId, {
      data: {
        ...currentNode.data,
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
    const refMap = {
      to: toRef.current,
      cc: ccRef.current,
      bcc: bccRef.current,
      replyTo: replyToRef.current,
      from: fromRef.current,
      subject: subjectRef.current,
      html: htmlRef.current,
      text: textRef.current,
    } as const;
    const valueMap = {
      to: template.to || "",
      cc: template.cc || "",
      bcc: template.bcc || "",
      replyTo: template.replyTo || "",
      from: template.from || "",
      subject: template.subject || "",
      html: template.html || "",
      text: template.text || "",
    } as const;
    const el = refMap[activeField];
    const currentValue = valueMap[activeField];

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
          debounceMs={600}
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
              title="Detect {{variable}} placeholders from Recipients, Headers, Subject, HTML, and Text"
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
                key={idx}
                className="p-2.5 rounded-lg border border-border/50 bg-muted/15 flex flex-col gap-2"
              >
                <div className="flex items-center gap-1.5">
                  <LocalInput
                    debounceMs={600}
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
                    onValueChange={(val: "string" | "string[]" | "number" | "boolean") =>
                      handleUpdateVariable(idx, { type: val })
                    }
                  >
                    <SelectTrigger className="h-7 w-24 text-[11px] font-mono">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="string">string</SelectItem>
                      <SelectItem value="string[]">string[]</SelectItem>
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
                    debounceMs={600}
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

      {/* Recipients & Email Headers */}
      {(() => {
        const headerFields: Array<{
          key: EmailHeaderFieldKey;
          label: string;
          inlinePlaceholder: string;
          suggestedVar: string;
          ref: React.RefObject<HTMLInputElement | null>;
        }> = [
          {
            key: "to",
            label: "Send To (To)",
            inlinePlaceholder: "user@example.com; team@example.com",
            suggestedVar: "email",
            ref: toRef,
          },
          {
            key: "cc",
            label: "CC",
            inlinePlaceholder: "ops@acme.com; lead@acme.com",
            suggestedVar: "cc",
            ref: ccRef,
          },
          {
            key: "bcc",
            label: "BCC",
            inlinePlaceholder: "archive@acme.com; audit@acme.com",
            suggestedVar: "bcc",
            ref: bccRef,
          },
          {
            key: "replyTo",
            label: "Reply-To",
            inlinePlaceholder: "support@acme.com",
            suggestedVar: "replyTo",
            ref: replyToRef,
          },
          {
            key: "from",
            label: "From Override",
            inlinePlaceholder: defaultFromEmail || "Uses Email node default",
            suggestedVar: "fromEmail",
            ref: fromRef,
          },
        ];

        const getFieldMode = (key: EmailHeaderFieldKey): HeaderMappingMode => {
          const explicit = headerModes[key];
          if (explicit) return explicit;
          return extractSingleTemplateVar(template[key]) ? "input" : "inline";
        };

        const switchFieldMode = (
          key: EmailHeaderFieldKey,
          suggestedVar: string,
          nextMode: HeaderMappingMode,
        ) => {
          setHeaderModes((prev) => ({ ...prev, [key]: nextMode }));
          const currentVal = template[key] || "";
          if (nextMode === "inline") {
            if (extractSingleTemplateVar(currentVal)) {
              updateTemplate({ [key]: "" });
            }
            return;
          }
          // Switching to input mapping mode
          if (extractSingleTemplateVar(currentVal)) return;
          const matchingVar = variables.find((v) => v.name === suggestedVar);
          if (matchingVar) {
            updateTemplate({ [key]: `{{${matchingVar.name}}}` });
          }
        };

        const bindHeaderInputVar = (key: EmailHeaderFieldKey, val: string) => {
          if (val === "__clear__") {
            updateTemplate({ [key]: "" });
            return;
          }
          if (val.startsWith("__create__:")) {
            const newVarName = val.slice("__create__:".length);
            const exists = variables.some((v) => v.name === newVarName);
            const nextVariables = exists
              ? variables
              : [
                  ...variables,
                  { name: newVarName, type: "string" as const, required: true, defaultValue: "" },
                ];
            updateTemplate({
              [key]: `{{${newVarName}}}`,
              variables: nextVariables,
            });
            return;
          }
          updateTemplate({ [key]: `{{${val}}}` });
        };

        const renderHeaderField = (field: (typeof headerFields)[number]) => {
          const mode = getFieldMode(field.key);
          const currentVal = template[field.key] || "";
          const boundVar = extractSingleTemplateVar(currentVal);
          const selectableVars = variables.filter((v) => v.name);
          const hasSuggested = selectableVars.some(
            (v) => v.name === field.suggestedVar,
          );

          return (
            <div key={field.key} className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-1">
                <Label className="text-xs font-semibold truncate">
                  {field.label}
                </Label>
                <div className="inline-flex items-center rounded border border-border/60 bg-background/60 p-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      switchFieldMode(field.key, field.suggestedVar, "inline")
                    }
                    className={`px-1.5 py-0.5 rounded-[3px] text-[9.5px] font-medium transition-colors cursor-pointer ${
                      mode === "inline"
                        ? "bg-sky-500/20 text-sky-600 dark:text-sky-400"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                    title="Enter a static email address or text"
                  >
                    Inline
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      switchFieldMode(field.key, field.suggestedVar, "input")
                    }
                    className={`px-1.5 py-0.5 rounded-[3px] text-[9.5px] font-medium transition-colors cursor-pointer ${
                      mode === "input"
                        ? "bg-sky-500/20 text-sky-600 dark:text-sky-400"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                    title="Map from a template input variable"
                  >
                    Input
                  </button>
                </div>
              </div>

              {mode === "input" ? (
                <Select
                  value={boundVar || "__clear__"}
                  onValueChange={(val) => bindHeaderInputVar(field.key, val)}
                >
                  <SelectTrigger className="h-8 text-xs font-mono">
                    <SelectValue placeholder="Select input variable..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__clear__" className="text-xs text-muted-foreground">
                      Not set
                    </SelectItem>
                    {selectableVars.map((v) => (
                      <SelectItem
                        key={v.name}
                        value={v.name}
                        className="text-xs font-mono"
                      >
                        {`{{${v.name}}}`} ({v.type})
                      </SelectItem>
                    ))}
                    {boundVar &&
                      !selectableVars.some((v) => v.name === boundVar) && (
                        <SelectItem value={boundVar} className="text-xs font-mono">
                          {`{{${boundVar}}}`}
                        </SelectItem>
                      )}
                    {!hasSuggested && (
                      <SelectItem
                        value={`__create__:${field.suggestedVar}`}
                        className="text-xs font-mono text-sky-600 dark:text-sky-400"
                      >
                        + Create {`{{${field.suggestedVar}}}`}
                      </SelectItem>
                    )}
                  </SelectContent>
                </Select>
              ) : (
                <LocalInput
                  ref={field.ref}
                  debounceMs={600}
                  className="h-8 text-xs font-mono"
                  placeholder={field.inlinePlaceholder}
                  value={currentVal}
                  onFocus={() => setActiveField(field.key)}
                  onChange={(e) => updateTemplate({ [field.key]: e.target.value })}
                />
              )}
            </div>
          );
        };

        return (
          <div className="flex flex-col gap-2.5 p-3 rounded-lg border border-border/50 bg-muted/10">
            <Label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
              Recipients &amp; Headers
            </Label>
            <div className="grid grid-cols-1 gap-2.5">
              {renderHeaderField(headerFields[0]!)}
              <div className="grid grid-cols-2 gap-2">
                {renderHeaderField(headerFields[1]!)}
                {renderHeaderField(headerFields[2]!)}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {renderHeaderField(headerFields[3]!)}
                {renderHeaderField(headerFields[4]!)}
              </div>
            </div>
            <div className="px-2.5 py-1.5 rounded-md bg-background/60 border border-border/50 text-[10.5px] text-muted-foreground leading-relaxed">
              <strong className="text-foreground font-medium">Note:</strong> Add <code className="font-mono text-foreground px-1 py-0.2 rounded bg-muted">;</code> after an email to include multiple addresses in <strong>Inline</strong> mode (e.g. <code className="font-mono">ops@acme.com; lead@acme.com</code>), or switch to <strong>Input</strong> to map <code className="font-mono">string</code> / <code className="font-mono">string[]</code> variables.
            </div>
          </div>
        );
      })()}

      {/* Template Body */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">Subject</Label>
          <LocalInput
            ref={subjectRef}
            debounceMs={600}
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
            debounceMs={600}
            className="min-h-[140px] text-xs font-mono [field-sizing:normal] resize-y"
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
            debounceMs={600}
            className="min-h-[80px] text-xs font-mono [field-sizing:normal] resize-y"
            placeholder="Welcome, {{name}}!"
            value={template.text || ""}
            onFocus={() => setActiveField("text")}
            onChange={(e) => updateTemplate({ text: e.target.value })}
          />
        </div>
      </div>

      {/* Rendered Output Preview */}
      <div className="flex flex-col gap-2.5 p-3 rounded-lg border border-border/50 bg-muted/20">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
            Preview Output
          </Label>
          {Object.values(previewValues).some((v) => v !== "") && (
            <button
              type="button"
              onClick={() => setPreviewValues({})}
              className="text-[10px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              Reset test values
            </button>
          )}
        </div>

        {variables.length > 0 && (
          <div className="grid grid-cols-2 gap-2 p-2 rounded-md border border-border/40 bg-background/50">
            {variables
              .filter((v) => v.name)
              .map((v, idx) => (
                <div key={`${idx}-${v.name}`} className="flex flex-col gap-1">
                  <label className="text-[10px] font-mono text-muted-foreground truncate">
                    {v.name}
                    <span className="opacity-60"> ({v.type})</span>
                  </label>
                  {v.type === "boolean" ? (
                    <Select
                      value={previewValues[v.name] || "unset"}
                      onValueChange={(val) =>
                        setPreviewValues((prev) => ({
                          ...prev,
                          [v.name]: val === "unset" ? "" : val,
                        }))
                      }
                    >
                      <SelectTrigger className="h-7 text-xs font-mono">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="unset" className="text-xs text-muted-foreground">
                          Default ({v.defaultValue || `[${v.name}]`})
                        </SelectItem>
                        <SelectItem value="true" className="text-xs font-mono">
                          true
                        </SelectItem>
                        <SelectItem value="false" className="text-xs font-mono">
                          false
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      type={v.type === "number" ? "number" : "text"}
                      className="h-7 text-xs font-mono nokey"
                      placeholder={v.defaultValue || `[${v.name}]`}
                      value={previewValues[v.name] ?? ""}
                      onKeyDown={(e) => {
                        if (e.key === "Backspace" || e.key === "Delete") {
                          e.stopPropagation();
                        }
                      }}
                      onChange={(e) =>
                        setPreviewValues((prev) => ({
                          ...prev,
                          [v.name]: e.target.value,
                        }))
                      }
                    />
                  )}
                </div>
              ))}
          </div>
        )}

        <div className="rounded-lg border border-zinc-200 bg-white text-zinc-900 overflow-hidden shadow-sm">
          {/* Email Client Header */}
          <div className="px-4 py-2.5 bg-zinc-50 border-b border-zinc-200 flex flex-col gap-1">
            <div className="text-[13px] font-semibold text-zinc-900 leading-snug break-words">
              {interpolatePreview(template.subject || "", variables, previewValues) || "(No subject)"}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] text-zinc-500">
              <span className="truncate">
                From:{" "}
                <span className="text-zinc-700 font-medium">
                  {template.from
                    ? interpolatePreview(template.from, variables, previewValues)
                    : defaultFromEmail || "Acme <onboarding@resend.dev>"}
                </span>
              </span>
              <span className="text-[10px] font-mono text-zinc-600 truncate">
                To: {template.to ? interpolatePreview(template.to, variables, previewValues) : "user@example.com"}
              </span>
            </div>
            {(template.cc || template.bcc || template.replyTo) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] font-mono text-zinc-500">
                {template.cc && (
                  <span className="truncate">
                    CC: {interpolatePreview(template.cc, variables, previewValues)}
                  </span>
                )}
                {template.bcc && (
                  <span className="truncate">
                    BCC: {interpolatePreview(template.bcc, variables, previewValues)}
                  </span>
                )}
                {template.replyTo && (
                  <span className="truncate">
                    Reply-To: {interpolatePreview(template.replyTo, variables, previewValues)}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Email Body */}
          {template.html ? (
            <div
              className="w-full min-h-[120px] p-4 text-[13px] leading-relaxed [&_h1]:text-xl [&_h1]:font-bold [&_h1]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:mb-1.5 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:mb-1 [&_p]:mb-2 [&_a]:text-sky-600 [&_a]:underline"
              dangerouslySetInnerHTML={{
                __html: sanitizeEmailPreviewHtml(
                  interpolatePreview(template.html, variables, previewValues, true),
                ),
              }}
            />
          ) : (
            <div className="w-full min-h-[120px] p-4 text-[13px] text-zinc-800 whitespace-pre-wrap break-words leading-relaxed">
              {interpolatePreview(template.text || "", variables, previewValues)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
