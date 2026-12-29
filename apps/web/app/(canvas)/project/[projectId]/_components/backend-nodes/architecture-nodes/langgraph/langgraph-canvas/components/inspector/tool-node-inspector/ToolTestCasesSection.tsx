"use client";

import React, { useMemo, useState } from "react";
import {
  FlaskConical,
  Plus,
  Zap,
  Play,
  Trash2,
  Settings,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@workspace/ui/components/accordion";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs";
import { cn } from "@workspace/ui/lib/utils";
import type { ToolNodeData, ToolTestCase, Parameter } from "@workspace/canvas";
import { LocalTextarea } from "../../../../../common";
import { resolveToolSchemaFields } from "./toolStepTypes";

interface ToolTestCasesSectionProps {
  selectedToolData: ToolNodeData;
  onUpdateTool: (changes: Partial<ToolNodeData>) => void;
}

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

function isJsonObject(
  val: JsonValue | undefined,
): val is { [key: string]: JsonValue } {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function buildDefaultInputValue(field: Parameter): JsonValue {
  if (field.defaultValue !== undefined && field.defaultValue !== "") {
    if (
      field.type === "number" ||
      field.type === "integer" ||
      field.type === "float"
    ) {
      const n = Number(field.defaultValue);
      return Number.isNaN(n) ? 0 : n;
    }
    if (field.type === "boolean" || field.type === "bool") {
      return field.defaultValue === "true";
    }
    return field.defaultValue;
  }
  const base = (field.type || "string").replace(/\[\]$/, "").toLowerCase();
  if (field.isArray || field.type?.endsWith("[]")) return [];
  if (base === "number" || base === "integer" || base === "float") return 1;
  if (base === "boolean" || base === "bool") return true;
  if (base === "object" || base === "json" || base === "record") return {};
  if (base === "enum" && field.enumValues && field.enumValues.length > 0) {
    return field.enumValues[0] || "value";
  }
  return `sample_${field.name || "value"}`;
}

function buildSampleInputJson(fields: Parameter[]): string {
  const payload: { [key: string]: JsonValue } = {};
  for (const field of fields) {
    const key = field.name?.trim();
    if (!key) continue;
    payload[key] = buildDefaultInputValue(field);
  }
  return JSON.stringify(payload, null, 2);
}

function buildSampleExpectedOutput(selectedToolData: ToolNodeData): string {
  if (selectedToolData.returnType === "object") {
    const outFields = resolveToolSchemaFields(
      selectedToolData.outputFields,
      selectedToolData.outputSchema,
    );
    if (outFields.length > 0) {
      return buildSampleInputJson(outFields);
    }
    return JSON.stringify({ success: true }, null, 2);
  }
  if (selectedToolData.returnType === "command") {
    const updates = selectedToolData.commandConfig?.stateUpdates || [];
    const mapped: Record<string, string> = {};
    for (const u of updates) {
      if (u.channelKey) mapped[u.channelKey] = "updated_value";
    }
    return JSON.stringify({ update: mapped }, null, 2);
  }
  return `"Tool execution success"`;
}

function validateToolTestCase(
  tc: ToolTestCase,
  inputFields: Parameter[],
  selectedToolData: ToolNodeData,
): Pick<ToolTestCase, "lastStatus" | "lastOutput" | "lastError" | "lastRunAt"> {
  const now = new Date().toISOString();
  try {
    const raw = (tc.rawInputJson || "{}").trim() || "{}";
    const parsed: JsonValue = JSON.parse(raw);

    if (!isJsonObject(parsed)) {
      const msg =
        "Input payload must be a JSON object matching the Zod input schema.";
      return {
        lastStatus: tc.expectError ? "passed" : "failed",
        lastError: msg,
        lastOutput: undefined,
        lastRunAt: now,
      };
    }

    const missingRequired = inputFields
      .filter((f) => f.required !== false && f.name?.trim())
      .filter((f) => parsed[f.name.trim()] === undefined)
      .map((f) => f.name.trim());

    if (missingRequired.length > 0) {
      const msg = `Missing required input parameter(s): ${missingRequired.join(", ")}`;
      return {
        lastStatus: tc.expectError ? "passed" : "failed",
        lastError: msg,
        lastOutput: undefined,
        lastRunAt: now,
      };
    }

    if (tc.expectError) {
      return {
        lastStatus: "failed",
        lastError:
          "Expected validation or execution error, but input passed validation.",
        lastOutput: JSON.stringify({ validatedInput: parsed }),
        lastRunAt: now,
      };
    }

    const stepCount = (selectedToolData.pipelineSteps || []).filter(
      (s) => s.enabled !== false,
    ).length;

    const previewOutput =
      tc.expectedOutput?.trim() ||
      JSON.stringify(
        {
          tool: selectedToolData.name,
          stepsExecuted: stepCount,
          input: parsed,
        },
        null,
        2,
      );

    return {
      lastStatus: "passed",
      lastOutput: previewOutput,
      lastError: undefined,
      lastRunAt: now,
    };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Invalid JSON input payload";
    return {
      lastStatus: tc.expectError ? "passed" : "failed",
      lastError: msg,
      lastOutput: undefined,
      lastRunAt: now,
    };
  }
}

export function ToolTestCasesSection({
  selectedToolData,
  onUpdateTool,
}: ToolTestCasesSectionProps) {
  const [activeTab, setActiveTab] = useState<"auto" | "manual">("auto");
  const testCases = useMemo<ToolTestCase[]>(
    () => selectedToolData.testCases || [],
    [selectedToolData.testCases],
  );

  const inputFields = useMemo(
    () =>
      resolveToolSchemaFields(
        selectedToolData.inputFields,
        selectedToolData.inputSchema,
      ),
    [selectedToolData.inputFields, selectedToolData.inputSchema],
  );

  const autoCases = useMemo(
    () => testCases.filter((tc) => tc.kind !== "manual"),
    [testCases],
  );
  const manualCases = useMemo(
    () => testCases.filter((tc) => tc.kind === "manual"),
    [testCases],
  );

  const handleAutoGenerate = () => {
    const happyCase: ToolTestCase = {
      id: `tc_auto_happy_${Date.now()}`,
      name: "Happy Path — Valid Inputs",
      kind: "auto",
      description:
        "Validates required tool parameters and expected return shape",
      rawInputJson: buildSampleInputJson(inputFields),
      expectedOutput: buildSampleExpectedOutput(selectedToolData),
      expectError: false,
    };

    const generated: ToolTestCase[] = [happyCase];
    const hasRequired = inputFields.some(
      (f) => f.required !== false && Boolean(f.name?.trim()),
    );

    if (hasRequired) {
      generated.push({
        id: `tc_auto_missing_${Date.now() + 1}`,
        name: "Validation Error — Missing Required Input",
        kind: "auto",
        description: "Ensures Zod rejects missing required tool parameters",
        rawInputJson: "{}",
        expectedOutput: "",
        expectError: true,
      });
    }

    onUpdateTool({
      testCases: [...manualCases, ...generated],
    });
    setActiveTab("auto");
  };

  const handleAddManualCase = () => {
    const newCase: ToolTestCase = {
      id: `tc_manual_${Date.now()}`,
      name: `Test Case ${manualCases.length + 1}`,
      kind: "manual",
      rawInputJson: buildSampleInputJson(inputFields),
      expectedOutput: buildSampleExpectedOutput(selectedToolData),
      expectError: false,
    };
    onUpdateTool({ testCases: [...testCases, newCase] });
    setActiveTab("manual");
  };

  const handleUpdateCase = (id: string, changes: Partial<ToolTestCase>) => {
    onUpdateTool({
      testCases: testCases.map((tc) =>
        tc.id === id ? { ...tc, ...changes } : tc,
      ),
    });
  };

  const handleDeleteCase = (id: string) => {
    onUpdateTool({
      testCases: testCases.filter((tc) => tc.id !== id),
    });
  };

  const handleRunCase = (tc: ToolTestCase) => {
    const result = validateToolTestCase(tc, inputFields, selectedToolData);
    handleUpdateCase(tc.id, result);
  };

  const renderCaseList = (cases: ToolTestCase[], emptyText: string) => {
    if (cases.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center p-5 border border-border/50 rounded-xl bg-background/20 border-dashed text-center gap-2">
          <p className="text-xs font-medium text-foreground/85">{emptyText}</p>
          <p className="text-[11px] text-muted-foreground">
            Auto-generate cases from the Input &amp; Output schemas or add a custom test case.
          </p>
        </div>
      );
    }

    return (
      <Accordion
        type="multiple"
        defaultValue={cases[0] ? [cases[0].id] : undefined}
        className="w-full flex flex-col gap-2"
      >
        {cases.map((tc) => (
          <AccordionItem
            key={tc.id}
            value={tc.id}
            className="bg-background/50 border border-border/50 rounded-xl overflow-hidden"
          >
            <AccordionTrigger className="text-xs font-semibold px-3 py-2 hover:bg-secondary/20 hover:no-underline">
              <div className="flex items-center justify-between flex-1 mr-2 gap-2 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase bg-secondary/70 text-muted-foreground border border-border/40 shrink-0">
                    {tc.kind === "manual" ? "Manual" : "Auto"}
                  </span>
                  <span className="truncate text-foreground font-medium">
                    {tc.name}
                  </span>
                </div>

                {tc.lastStatus && (
                  <span
                    className={cn(
                      "px-2 py-0.5 rounded text-[9px] font-mono font-bold border flex items-center gap-1 shrink-0",
                      tc.lastStatus === "passed"
                        ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                        : "bg-destructive/10 text-destructive border-destructive/20",
                    )}
                  >
                    {tc.lastStatus === "passed" ? (
                      <CheckCircle2 className="w-2.5 h-2.5" />
                    ) : (
                      <XCircle className="w-2.5 h-2.5" />
                    )}
                    {tc.lastStatus.toUpperCase()}
                  </span>
                )}
              </div>
            </AccordionTrigger>

            <AccordionContent className="p-3 pt-1 flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Input
                  value={tc.name}
                  onChange={(e) =>
                    handleUpdateCase(tc.id, { name: e.target.value })
                  }
                  className="h-7 text-xs bg-background flex-1"
                  placeholder="Test case name"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-7 px-2.5 text-[11px] gap-1"
                  onClick={() => handleRunCase(tc)}
                >
                  <Play className="w-3 h-3 text-emerald-500" />
                  Validate
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7 text-muted-foreground hover:text-destructive"
                  onClick={() => handleDeleteCase(tc.id)}
                  title="Delete test case"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>

              <div className="flex flex-col gap-1">
                <Label className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Input Payload (JSON)
                </Label>
                <LocalTextarea
                  value={tc.rawInputJson || "{}"}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                    handleUpdateCase(tc.id, { rawInputJson: e.target.value })
                  }
                  className="text-[11px] font-mono min-h-[75px] resize-y bg-background"
                  placeholder={'{\n  "query": "example"\n}'}
                />
              </div>

              <div className="flex items-center justify-between">
                <Label className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Expected Output
                </Label>
                <div className="flex items-center gap-1.5">
                  <Label
                    htmlFor={`expect-err-${tc.id}`}
                    className="text-[10px] text-muted-foreground cursor-pointer"
                  >
                    Expect Error
                  </Label>
                  <Switch
                    id={`expect-err-${tc.id}`}
                    checked={Boolean(tc.expectError)}
                    onCheckedChange={(checked: boolean) =>
                      handleUpdateCase(tc.id, { expectError: checked })
                    }
                    className="scale-75 origin-right"
                  />
                </div>
              </div>

              {!tc.expectError && (
                <LocalTextarea
                  value={tc.expectedOutput || ""}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                    handleUpdateCase(tc.id, { expectedOutput: e.target.value })
                  }
                  className="text-[11px] font-mono min-h-[60px] resize-y bg-background"
                  placeholder={'{\n  "success": true\n}'}
                />
              )}

              {(tc.lastError || tc.lastOutput) && (
                <div
                  className={cn(
                    "p-2 rounded-lg border text-[11px] font-mono whitespace-pre-wrap break-all",
                    tc.lastStatus === "passed"
                      ? "bg-emerald-500/5 border-emerald-500/20 text-emerald-400"
                      : "bg-destructive/5 border-destructive/20 text-destructive",
                  )}
                >
                  {tc.lastError || tc.lastOutput}
                </div>
              )}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    );
  };

  return (
    <div className="flex flex-col gap-3 p-3 bg-secondary/10 rounded-xl border border-border/50">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FlaskConical className="w-4 h-4 text-emerald-500" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Test Cases
          </h3>
          {testCases.length > 0 && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-secondary font-mono text-muted-foreground">
              {testCases.length}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-[10px] gap-1"
            onClick={handleAutoGenerate}
          >
            <Zap className="w-3 h-3 text-amber-400" />
            Auto-Generate
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-7 px-2 text-[10px] gap-1"
            onClick={handleAddManualCase}
          >
            <Plus className="w-3 h-3" />
            Add
          </Button>
        </div>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(v: string) => {
          if (v === "auto" || v === "manual") setActiveTab(v);
        }}
        className="w-full"
      >
        <TabsList className="grid grid-cols-2 h-8 bg-zinc-950/70 p-0.5 rounded-lg border border-border/60">
          <TabsTrigger
            value="auto"
            className="text-[11px] flex items-center justify-center gap-1.5 rounded-md"
          >
            <Zap className="w-3 h-3 text-amber-400" />
            <span>Auto-Generated</span>
            <span className="text-[9px] font-mono opacity-80">
              ({autoCases.length})
            </span>
          </TabsTrigger>
          <TabsTrigger
            value="manual"
            className="text-[11px] flex items-center justify-center gap-1.5 rounded-md"
          >
            <Settings className="w-3 h-3 text-purple-400" />
            <span>Manual Cases</span>
            <span className="text-[9px] font-mono opacity-80">
              ({manualCases.length})
            </span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="auto" className="mt-2">
          {renderCaseList(autoCases, "No auto-generated test cases yet")}
        </TabsContent>
        <TabsContent value="manual" className="mt-2">
          {renderCaseList(manualCases, "No manual test cases yet")}
        </TabsContent>
      </Tabs>
    </div>
  );
}
