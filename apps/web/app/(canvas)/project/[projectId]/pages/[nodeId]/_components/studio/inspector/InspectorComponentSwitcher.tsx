"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ComponentBindingType,
  CustomStudioComponent,
  LEGO_COMPONENT_REGISTRY,
  LEGO_PALETTE_CATEGORIES,
  StudioNode,
  getLegoComponentSpec,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import {
  Box,
  Check,
  ChevronsUpDown,
  Columns,
  Rows,
  Search,
  Sparkles,
  Square,
} from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";

interface InspectorComponentSwitcherProps {
  selectedNode: StudioNode;
  customComponents?: CustomStudioComponent[];
  onSelectComponent: (
    componentType: ComponentBindingType,
    customComponent?: CustomStudioComponent,
  ) => void;
}

const FRAME_PRIMITIVE_OPTIONS: ReadonlyArray<{
  type: ComponentBindingType;
  label: string;
  icon: typeof Box;
}> = [
  { type: "div", label: "Div", icon: Square },
  { type: "frame", label: "Frame", icon: Box },
  { type: "stack-v", label: "Stack (V)", icon: Rows },
  { type: "stack-h", label: "Stack (H)", icon: Columns },
];

const EXCLUDED_CATEGORY_TYPES = new Set<string>([
  "div",
  "frame",
  "stack-v",
  "stack-h",
  "container",
  "children-slot",
  "custom",
]);

function resolveCurrentDisplay(
  selectedNode: StudioNode,
  customComponents: CustomStudioComponent[],
): { label: string; typeTag: string } {
  if (selectedNode.nodeType === "frame") {
    if (selectedNode.htmlTag === "div" && selectedNode.frameLayout.display === "stack-v") {
      return { label: "Div", typeTag: "div" };
    }
    if (selectedNode.frameLayout.display === "stack-h") {
      return { label: "Stack (H)", typeTag: "stack-h" };
    }
    if (selectedNode.frameLayout.display === "stack-v") {
      return { label: "Stack (V)", typeTag: "stack-v" };
    }
    return { label: "Frame", typeTag: selectedNode.frameLayout.display };
  }
  if (selectedNode.nodeType === "component") {
    if (selectedNode.customComponentId) {
      const custom = customComponents.find(
        (c) => c.id === selectedNode.customComponentId,
      );
      return {
        label: custom?.name || selectedNode.label || selectedNode.name,
        typeTag: "custom",
      };
    }
    const spec = getLegoComponentSpec(selectedNode.componentType);
    return {
      label: spec?.label || selectedNode.componentType,
      typeTag: selectedNode.componentType,
    };
  }
  return { label: selectedNode.label || selectedNode.name, typeTag: selectedNode.nodeType };
}

export function InspectorComponentSwitcher({
  selectedNode,
  customComponents = [],
  onSelectComponent,
}: InspectorComponentSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setSearch("");
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setSearch("");
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const current = resolveCurrentDisplay(selectedNode, customComponents);
  const query = search.trim().toLowerCase();

  const filteredFrames = useMemo(
    () =>
      FRAME_PRIMITIVE_OPTIONS.filter(
        (item) =>
          !query ||
          item.label.toLowerCase().includes(query) ||
          item.type.toLowerCase().includes(query),
      ),
    [query],
  );

  const filteredCustom = useMemo(
    () =>
      customComponents.filter(
        (c) =>
          !query ||
          c.name.toLowerCase().includes(query) ||
          (c.description || "").toLowerCase().includes(query),
      ),
    [customComponents, query],
  );

  const categoryGroups = useMemo(() => {
    const allSpecs = Object.values(LEGO_COMPONENT_REGISTRY).filter(
      (s) => !EXCLUDED_CATEGORY_TYPES.has(s.type),
    );
    return LEGO_PALETTE_CATEGORIES.map((cat) => {
      const items = allSpecs.filter(
        (spec) =>
          spec.category === cat.id &&
          (!query ||
            spec.label.toLowerCase().includes(query) ||
            spec.type.toLowerCase().includes(query) ||
            (spec.toolGroup?.label.toLowerCase().includes(query) ?? false)),
      );
      return { id: cat.id, label: cat.label, items };
    }).filter((g) => g.items.length > 0);
  }, [query]);

  const isFrameSelected = (type: ComponentBindingType) => {
    if (selectedNode.nodeType !== "frame") return false;
    if (type === "div") {
      return selectedNode.htmlTag === "div" && selectedNode.frameLayout.display === "stack-v";
    }
    if (type === "stack-h") return selectedNode.frameLayout.display === "stack-h";
    if (type === "stack-v") {
      return selectedNode.frameLayout.display === "stack-v" && selectedNode.htmlTag !== "div";
    }
    return false;
  };

  const selectAndClose = (
    componentType: ComponentBindingType,
    customComponent?: CustomStudioComponent,
  ) => {
    onSelectComponent(componentType, customComponent);
    setOpen(false);
    setSearch("");
  };

  return (
    <div ref={containerRef} className="space-y-1 relative">
      <Label className="text-[11px]">Component</Label>
      <Button
        type="button"
        variant="outline"
        role="combobox"
        aria-expanded={open}
        aria-label="Change component"
        onClick={() => {
          setOpen((prev) => {
            if (prev) setSearch("");
            return !prev;
          });
        }}
        className="w-full h-7 justify-between px-2 text-xs font-normal bg-background"
      >
        <span className="flex items-center gap-1.5 min-w-0 truncate">
          <span className="truncate font-medium">{current.label}</span>
          <span className="text-[10px] font-mono text-muted-foreground truncate">
            {current.typeTag}
          </span>
        </span>
        <ChevronsUpDown className="w-3.5 h-3.5 text-muted-foreground shrink-0 ml-1" />
      </Button>

      {open && (
        <div
          role="listbox"
          aria-label="Component options"
          className="absolute left-0 right-0 top-full mt-1 z-50 rounded-md border border-border bg-popover text-popover-foreground shadow-md overflow-hidden"
        >
          <div className="p-2 border-b border-border/60">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2 top-2" />
              <Input
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search components..."
                className="h-7 pl-7 text-xs bg-background"
              />
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto p-1 space-y-2">
            {filteredFrames.length > 0 && (
              <div className="space-y-0.5">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Frames &amp; Containers
                </div>
                {filteredFrames.map((item) => {
                  const Icon = item.icon;
                  const active = isFrameSelected(item.type);
                  return (
                    <button
                      key={item.type}
                      type="button"
                      onClick={() => selectAndClose(item.type)}
                      className={cn(
                        "w-full px-2 py-1.5 rounded text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors",
                        active
                          ? "bg-primary/15 text-foreground font-medium"
                          : "hover:bg-accent/60 text-foreground/90",
                      )}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <Icon className="w-3.5 h-3.5 text-primary shrink-0" />
                        <span className="truncate">{item.label}</span>
                        <span className="text-[10px] font-mono text-muted-foreground">
                          {item.type}
                        </span>
                      </span>
                      {active && <Check className="w-3.5 h-3.5 text-primary shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}

            {filteredCustom.length > 0 && (
              <div className="space-y-0.5">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Custom Components
                </div>
                {filteredCustom.map((comp) => {
                  const active =
                    selectedNode.nodeType === "component" &&
                    selectedNode.customComponentId === comp.id;
                  return (
                    <button
                      key={comp.id}
                      type="button"
                      onClick={() => selectAndClose("custom", comp)}
                      className={cn(
                        "w-full px-2 py-1.5 rounded text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors",
                        active
                          ? "bg-primary/15 text-foreground font-medium"
                          : "hover:bg-accent/60 text-foreground/90",
                      )}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                        <span className="truncate">{comp.name}</span>
                      </span>
                      {active && <Check className="w-3.5 h-3.5 text-primary shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}

            {categoryGroups.map((grp) => (
              <div key={grp.id} className="space-y-0.5">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {grp.label}
                </div>
                {grp.items.map((spec) => {
                  const active =
                    selectedNode.nodeType === "component" &&
                    !selectedNode.customComponentId &&
                    selectedNode.componentType === spec.type;
                  return (
                    <button
                      key={spec.type}
                      type="button"
                      onClick={() => selectAndClose(spec.type)}
                      className={cn(
                        "w-full px-2 py-1.5 rounded text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors",
                        active
                          ? "bg-primary/15 text-foreground font-medium"
                          : "hover:bg-accent/60 text-foreground/90",
                      )}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="truncate">{spec.label}</span>
                        <span className="text-[10px] font-mono text-muted-foreground truncate">
                          {spec.type}
                        </span>
                      </span>
                      {active && <Check className="w-3.5 h-3.5 text-primary shrink-0" />}
                    </button>
                  );
                })}
              </div>
            ))}

            {filteredFrames.length === 0 &&
              filteredCustom.length === 0 &&
              categoryGroups.length === 0 && (
                <div className="px-2 py-4 text-center text-xs text-muted-foreground">
                  No matching components
                </div>
              )}
          </div>
        </div>
      )}
    </div>
  );
}
