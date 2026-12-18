"use client";

import React, { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Textarea } from "@workspace/ui/components/textarea";
import { CustomStudioComponent, SectionComponentBinding } from "@workspace/canvas";

interface CustomComponentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sourceBinding?: SectionComponentBinding | null;
  onSave: (component: CustomStudioComponent) => void;
}

export function CustomComponentDialog({
  open,
  onOpenChange,
  sourceBinding,
  onSave,
}: CustomComponentDialogProps) {
  const [name, setName] = useState(
    sourceBinding ? `${sourceBinding.name || "Custom"}Brick` : "CustomCard",
  );
  const [description, setDescription] = useState(sourceBinding?.description || "");
  const [mode, setMode] = useState<"prefab" | "code">(
    sourceBinding ? "prefab" : "code",
  );
  const [colSpan, setColSpan] = useState<number>(sourceBinding?.grid?.colSpan ?? 4);
  const [rowSpan, setRowSpan] = useState<number>(sourceBinding?.grid?.rowSpan ?? 3);
  const [tsxCode, setTsxCode] = useState<string>(
    `"use client";

import React from "react";
import styles from "./CustomCard.module.css";

export function CustomCard({ onAction }: { onAction?: () => void }) {
  return (
    <div className={styles.root} onClick={onAction}>
      <h3 className="text-sm font-semibold">Custom Lego Component</h3>
      <p className="text-xs text-muted-foreground">Fits cleanly into your 12-col grid</p>
    </div>
  );
}
`,
  );
  const [cssCode, setCssCode] = useState<string>(
    `.root {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background-color: var(--card);
  height: 100%;
}
`,
  );

  React.useEffect(() => {
    if (open) {
      setName(sourceBinding ? `${sourceBinding.name || "Custom"}Brick` : "CustomCard");
      setDescription(sourceBinding?.description || "");
      setMode(sourceBinding ? "prefab" : "code");
      setColSpan(sourceBinding?.grid?.colSpan ?? 4);
      setRowSpan(sourceBinding?.grid?.rowSpan ?? 3);
    }
  }, [open, sourceBinding]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim().replace(/[^a-zA-Z0-9]/g, "") || "CustomBrick";
    const component: CustomStudioComponent = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      description: description.trim() || undefined,
      mode,
      defaultGrid: {
        colSpan: Math.max(1, Math.min(12, colSpan)),
        rowSpan: Math.max(1, Math.min(20, rowSpan)),
      },
      minCols: 1,
      minRows: 1,
      ...(mode === "prefab"
        ? {
            style: sourceBinding?.style,
            elements:
              sourceBinding?.elements && sourceBinding.elements.length > 0
                ? sourceBinding.elements
                : [
                    {
                      id: `el-${Date.now()}`,
                      name: cleanName,
                      elementType: sourceBinding?.componentType || "text",
                      label: sourceBinding?.label || cleanName,
                    },
                  ],
          }
        : {
            tsxCode,
            cssCode,
          }),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    onSave(component);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Create Custom Lego Component</DialogTitle>
          <DialogDescription>
            Save a reusable Lego brick with fixed grid sizing so it snaps onto any page in this WebApp.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Component Name (PascalCase)</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="PricingCard"
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Authoring Mode</Label>
              <div className="flex gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={mode === "prefab" ? "default" : "outline"}
                  className="flex-1 h-8 text-xs"
                  onClick={() => setMode("prefab")}
                >
                  Visual Prefab
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={mode === "code" ? "default" : "outline"}
                  className="flex-1 h-8 text-xs"
                  onClick={() => setMode("code")}
                >
                  TSX + CSS Code
                </Button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Default Columns (1-12)</Label>
              <Input
                type="number"
                min={1}
                max={12}
                value={colSpan}
                onChange={(e) => setColSpan(Number(e.target.value) || 4)}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Default Rows</Label>
              <Input
                type="number"
                min={1}
                max={20}
                value={rowSpan}
                onChange={(e) => setRowSpan(Number(e.target.value) || 3)}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Description</Label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Reusable brick"
                className="h-8 text-xs"
              />
            </div>
          </div>

          {mode === "code" && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">UI Component TSX</Label>
                <Textarea
                  value={tsxCode}
                  onChange={(e) => setTsxCode(e.target.value)}
                  className="h-44 font-mono text-[11px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">CSS Module (.module.css)</Label>
                <Textarea
                  value={cssCode}
                  onChange={(e) => setCssCode(e.target.value)}
                  className="h-44 font-mono text-[11px]"
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Save Custom Brick
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
