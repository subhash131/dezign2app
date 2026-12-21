"use client";

import React from "react";
import { Label } from "@workspace/ui/components/label";
import { Input } from "@workspace/ui/components/input";
import { Textarea } from "@workspace/ui/components/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  getAllowedHookTypesForScope,
  getHookCatalogEntry,
} from "@workspace/canvas";
import type { FrontendActionStepDraft } from "./types";

const DEFINE_HOOK_OPTIONS = getAllowedHookTypesForScope("page").filter(
  (entry) => entry.type !== "custom",
);

export interface DefineHookStepProps {
  draft: FrontendActionStepDraft;
  onChange: (updated: FrontendActionStepDraft) => void;
}

export const DefineHookStep: React.FC<DefineHookStepProps> = ({
  draft,
  onChange,
}) => {
  const hookType = draft.defineHookType || "useState";
  const entry = getHookCatalogEntry(hookType);
  const varName = draft.defineHookVarName || "value";
  const depsText = (draft.defineHookDeps || []).join(", ");

  const update = (patch: Partial<FrontendActionStepDraft>) => {
    onChange({ ...draft, ...patch });
  };

  return (
    <div className="space-y-2.5 text-xs">
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-[11px] text-muted-foreground">Hook</Label>
          <Select
            value={hookType}
            onValueChange={(nextType) => {
              const nextPatch: Partial<FrontendActionStepDraft> = {
                defineHookType: nextType,
              };
              if (nextType === "useState" && !draft.defineHookSetterName) {
                const base = (draft.defineHookVarName || "value").trim();
                nextPatch.defineHookSetterName = `set${base.charAt(0).toUpperCase()}${base.slice(1)}`;
              }
              update(nextPatch);
            }}
          >
            <SelectTrigger className="h-7 text-xs font-mono">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DEFINE_HOOK_OPTIONS.map((opt) => (
                <SelectItem key={opt.type} value={opt.type} className="text-xs font-mono">
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label className="text-[11px] text-muted-foreground">Variable Name</Label>
          <Input
            value={varName}
            onChange={(e) => update({ defineHookVarName: e.target.value })}
            placeholder="value"
            className="h-7 text-xs font-mono"
          />
        </div>
      </div>

      {hookType === "useState" && (
        <div className="space-y-1">
          <Label className="text-[11px] text-muted-foreground">Setter Name</Label>
          <Input
            value={draft.defineHookSetterName || ""}
            onChange={(e) => update({ defineHookSetterName: e.target.value })}
            placeholder={`set${varName.charAt(0).toUpperCase()}${varName.slice(1)}`}
            className="h-7 text-xs font-mono"
          />
        </div>
      )}

      {entry.supportsValue && (
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-[11px] text-muted-foreground">Value Type</Label>
            <Input
              value={draft.defineHookValueType || ""}
              onChange={(e) => update({ defineHookValueType: e.target.value })}
              placeholder="string, boolean, User"
              className="h-7 text-xs font-mono"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] text-muted-foreground">Initial Value</Label>
            <Input
              value={draft.defineHookInitialValue || ""}
              onChange={(e) => update({ defineHookInitialValue: e.target.value })}
              placeholder='"" / false / null'
              className="h-7 text-xs font-mono"
            />
          </div>
        </div>
      )}

      {entry.supportsDeps && (
        <div className="space-y-1">
          <Label className="text-[11px] text-muted-foreground">
            Dependencies (comma-separated)
          </Label>
          <Input
            value={depsText}
            onChange={(e) =>
              update({
                defineHookDeps: e.target.value
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
              })
            }
            placeholder="value, userId"
            className="h-7 text-xs font-mono"
          />
        </div>
      )}

      {(entry.category === "effect" ||
        entry.category === "performance" ||
        hookType === "useImperativeHandle") && (
        <div className="space-y-1">
          <Label className="text-[11px] text-muted-foreground">Body Code</Label>
          <Textarea
            value={draft.defineHookCode || ""}
            onChange={(e) => update({ defineHookCode: e.target.value })}
            placeholder="// Hook callback body..."
            className="min-h-[60px] text-xs font-mono"
          />
        </div>
      )}
    </div>
  );
};
