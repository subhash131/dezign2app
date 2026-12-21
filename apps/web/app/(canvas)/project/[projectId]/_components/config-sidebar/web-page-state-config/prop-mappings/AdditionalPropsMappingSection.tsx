"use client";

import React, { useMemo, useState } from "react";
import { Plus, Search, Trash2, X, Sliders, Sparkles } from "lucide-react";
import {
  ComponentExtraPropBinding,
  ComponentPropMappings,
  StateRenderComponent,
} from "@/types/canvas";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Label } from "@workspace/ui/components/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { cn } from "@workspace/ui/lib/utils";
import { StateStoreVariablePicker } from "../StateStoreVariablePicker";
import { StateStoreInfo } from "./types";
import {
  getPropCatalogEntry,
  getRelevantPropsForComponent,
  inferCustomPropCategory,
  isValidPropName,
  PropCatalogCategory,
  PropCatalogEntry,
} from "./propCatalog";

export interface AdditionalPropsMappingSectionProps {
  componentType: StateRenderComponent | string;
  propMappings: ComponentPropMappings;
  stateStores: StateStoreInfo[];
  onUpdatePropMapping: (changes: Partial<ComponentPropMappings>) => void;
}

const CATEGORY_LABELS: Record<PropCatalogCategory, string> = {
  component: "Component Props",
  style: "Styling",
  data: "Data Attributes (data-*)",
  aria: "Accessibility (aria-*)",
  dom: "DOM Attributes",
};

const CATEGORY_BADGE_CLASSES: Record<PropCatalogCategory, string> = {
  component: "text-cyan-500 border-cyan-500/30 bg-cyan-500/10",
  style: "text-violet-500 border-violet-500/30 bg-violet-500/10",
  data: "text-amber-500 border-amber-500/30 bg-amber-500/10",
  aria: "text-emerald-500 border-emerald-500/30 bg-emerald-500/10",
  dom: "text-muted-foreground border-border/60 bg-muted/40",
};

export const AdditionalPropsMappingSection: React.FC<AdditionalPropsMappingSectionProps> = React.memo(({
  componentType,
  propMappings,
  stateStores,
  onUpdatePropMapping,
}) => {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [customMode, setCustomMode] = useState(false);
  const [customPropName, setCustomPropName] = useState("");
  const [customValueType, setCustomValueType] = useState<ComponentExtraPropBinding["valueType"]>("string");

  const extraProps: Record<string, ComponentExtraPropBinding> = useMemo(
    () => propMappings.extraProps || {},
    [propMappings.extraProps],
  );

  const catalog = useMemo(
    () => getRelevantPropsForComponent(componentType),
    [componentType],
  );

  const addedKeys = useMemo(() => new Set(Object.keys(extraProps)), [extraProps]);

  const unaddedCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((entry) => {
      if (addedKeys.has(entry.key)) return false;
      if (!q) return true;
      return (
        entry.key.toLowerCase().includes(q) ||
        entry.label.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q)
      );
    });
  }, [catalog, addedKeys, search]);

  const groupedCatalog = useMemo(() => {
    const groups: Record<PropCatalogCategory, PropCatalogEntry[]> = {
      component: [],
      style: [],
      data: [],
      aria: [],
      dom: [],
    };
    unaddedCatalog.forEach((item) => {
      groups[item.category].push(item);
    });
    return groups;
  }, [unaddedCatalog]);

  const trimmedSearch = search.trim();
  const canAddCustomProp =
    trimmedSearch.length > 0 &&
    !addedKeys.has(trimmedSearch) &&
    !catalog.some((c) => c.key === trimmedSearch) &&
    isValidPropName(trimmedSearch);

  const handleAddProp = (
    propKey: string,
    entry?: PropCatalogEntry,
    explicitType?: ComponentExtraPropBinding["valueType"],
  ) => {
    const key = propKey.trim();
    if (!key || !isValidPropName(key) || addedKeys.has(key)) return;

    const valueType: ComponentExtraPropBinding["valueType"] =
      explicitType ??
      (entry?.valueType === "boolean"
        ? "boolean"
        : entry?.valueType === "number"
          ? "number"
          : entry?.valueType === "json"
            ? "json"
            : "string");

    const nextExtra: Record<string, ComponentExtraPropBinding> = {
      ...extraProps,
      [key]: {
        mode: "inline",
        value:
          entry?.defaultValue ??
          (valueType === "boolean" ? "true" : valueType === "json" ? "{}" : ""),
        valueType,
      },
    };
    onUpdatePropMapping({ extraProps: nextExtra });
    setPopoverOpen(false);
    setSearch("");
    setCustomMode(false);
    setCustomPropName("");
    setCustomValueType("string");
  };

  const handleUpdateProp = (propKey: string, patch: Partial<ComponentExtraPropBinding>) => {
    const existing = extraProps[propKey];
    if (!existing) return;
    onUpdatePropMapping({
      extraProps: {
        ...extraProps,
        [propKey]: {
          ...existing,
          ...patch,
        },
      },
    });
  };

  const handleRemoveProp = (propKey: string) => {
    const nextExtra = { ...extraProps };
    delete nextExtra[propKey];
    onUpdatePropMapping({
      extraProps: nextExtra,
    });
  };

  const entries = Object.entries(extraProps);

  return (
    <div className="flex flex-col gap-2.5 pt-2 border-t border-border/40">
      {/* Header + Add Prop Button */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Label className="text-[11px] font-semibold text-foreground flex items-center gap-1.5">
            <Sliders size={12} className="text-primary" />
            <span>Additional Props &amp; Attributes</span>
          </Label>
          {entries.length > 0 && (
            <Badge variant="outline" className="text-[9px] font-mono px-1.5 py-0 text-muted-foreground">
              {entries.length}
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setCustomMode(true);
              setCustomPropName("");
              setPopoverOpen(true);
            }}
            className="h-6 px-2 text-[11px] text-muted-foreground hover:text-cyan-500 hover:bg-cyan-500/10 gap-1 cursor-pointer"
            title="Add a custom prop or data-* attribute"
          >
            <Sparkles size={10} className="text-cyan-500" />
            <span>Custom</span>
          </Button>

          <Popover
            open={popoverOpen}
            onOpenChange={(open) => {
              setPopoverOpen(open);
              if (!open) {
                setSearch("");
                setCustomMode(false);
                setCustomPropName("");
                setCustomValueType("string");
              }
            }}
          >
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCustomMode(false)}
                className="h-6 px-2 text-[11px] border-cyan-500/30 text-cyan-600 dark:text-cyan-400 hover:bg-cyan-500/10 gap-1 cursor-pointer"
              >
                <Plus size={11} className="text-cyan-500" />
                <span>Add Prop</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              className="w-[320px] p-0 shadow-2xl border-border/80 bg-popover rounded-xl z-50 overflow-hidden"
            >
              {customMode ? (
                <div className="p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <Sparkles size={12} className="text-cyan-500" />
                      <span>Add Custom Prop</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setCustomMode(false)}
                      className="text-[10px] text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      Back to list
                    </button>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">
                      Prop / Attribute Name
                    </Label>
                    <input
                      value={customPropName}
                      onChange={(e) => setCustomPropName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddProp(customPropName, undefined, customValueType);
                        }
                      }}
                      placeholder="e.g. data-testid, data-cy, rel"
                      className="h-8 w-full px-2.5 text-xs font-mono rounded-md border border-border bg-background focus:outline-none focus:ring-1 focus:ring-cyan-500"
                      autoFocus
                    />
                    {customPropName.trim() && !isValidPropName(customPropName) && (
                      <p className="text-[10px] text-amber-500">
                        Must start with a letter, `_`, `:`, or `$` with no spaces.
                      </p>
                    )}
                    {customPropName.trim() && addedKeys.has(customPropName.trim()) && (
                      <p className="text-[10px] text-amber-500">
                        This prop is already added.
                      </p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">
                      Value Type
                    </Label>
                    <Select
                      value={customValueType}
                      onValueChange={(v) =>
                        setCustomValueType(v as ComponentExtraPropBinding["valueType"])
                      }
                    >
                      <SelectTrigger className="h-8 text-xs bg-background font-mono">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="z-[110]">
                        <SelectItem value="string" className="text-xs font-mono">
                          string (text / data-*)
                        </SelectItem>
                        <SelectItem value="boolean" className="text-xs font-mono">
                          boolean (true / false)
                        </SelectItem>
                        <SelectItem value="number" className="text-xs font-mono">
                          number
                        </SelectItem>
                        <SelectItem value="json" className="text-xs font-mono">
                          json / object
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex justify-end gap-1.5 pt-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setCustomMode(false)}
                      className="h-7 text-xs cursor-pointer"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={
                        !customPropName.trim() ||
                        !isValidPropName(customPropName) ||
                        addedKeys.has(customPropName.trim())
                      }
                      onClick={() => handleAddProp(customPropName, undefined, customValueType)}
                      className="h-7 text-xs cursor-pointer"
                    >
                      Add Prop
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center border-b border-border/50 px-3 py-2 gap-2 bg-muted/20">
                    <Search size={13} className="text-muted-foreground shrink-0" />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          if (canAddCustomProp) {
                            handleAddProp(trimmedSearch);
                          } else if (unaddedCatalog.length === 1 && unaddedCatalog[0]) {
                            handleAddProp(unaddedCatalog[0].key, unaddedCatalog[0]);
                          }
                        }
                      }}
                      placeholder="Search prop or type custom (e.g. data-testid)..."
                      className="h-6 w-full text-xs bg-transparent border-none shadow-none focus:outline-none placeholder:text-muted-foreground/60 text-foreground font-sans"
                      autoFocus
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => setSearch("")}
                        className="text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>

                  <div className="max-h-72 overflow-y-auto p-1.5 space-y-2">
                    {canAddCustomProp ? (
                      <button
                        type="button"
                        onClick={() => handleAddProp(trimmedSearch)}
                        className="w-full flex items-center justify-between p-2 rounded-lg text-xs bg-cyan-500/10 hover:bg-cyan-500/20 text-foreground border border-cyan-500/30 cursor-pointer transition-colors"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Sparkles size={12} className="text-cyan-500 shrink-0" />
                          <span className="truncate">
                            Add custom prop <code className="font-mono font-semibold text-cyan-500">{trimmedSearch}</code>
                          </span>
                        </div>
                        <Badge
                          variant="outline"
                          className={cn(
                            "text-[9px] font-mono px-1 py-0 shrink-0",
                            CATEGORY_BADGE_CLASSES[inferCustomPropCategory(trimmedSearch)],
                          )}
                        >
                          {trimmedSearch.startsWith("data-")
                            ? "data-*"
                            : trimmedSearch.startsWith("aria-")
                              ? "aria-*"
                              : "custom"}
                        </Badge>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomPropName(trimmedSearch);
                          setCustomMode(true);
                        }}
                        className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-xs bg-cyan-500/[0.07] hover:bg-cyan-500/15 text-foreground border border-cyan-500/25 cursor-pointer transition-colors"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Sparkles size={12} className="text-cyan-500 shrink-0" />
                          <span className="font-medium">Custom Prop...</span>
                          <span className="text-[10px] text-muted-foreground truncate">
                            data-*, aria-*, or any prop
                          </span>
                        </div>
                        <Plus size={12} className="text-cyan-500 shrink-0" />
                      </button>
                    )}

                    {trimmedSearch && !isValidPropName(trimmedSearch) && (
                      <div className="px-2 py-1.5 text-[10px] text-amber-500">
                        Prop name must start with a letter, `_`, `:`, or `$` and contain no spaces.
                      </div>
                    )}

                    {(Object.keys(CATEGORY_LABELS) as PropCatalogCategory[]).map((cat) => {
                      const items = groupedCatalog[cat];
                      if (!items || items.length === 0) return null;
                      return (
                        <div key={cat} className="space-y-0.5">
                          <div className="px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                            {CATEGORY_LABELS[cat]}
                          </div>
                          {items.map((item) => (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() => handleAddProp(item.key, item)}
                              className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-xs hover:bg-muted/50 text-left cursor-pointer transition-colors group"
                            >
                              <div className="flex flex-col min-w-0 pr-2">
                                <div className="flex items-center gap-1.5">
                                  <code className="font-mono text-[11px] font-semibold text-foreground group-hover:text-cyan-500">
                                    {item.key}
                                  </code>
                                  <span className="text-[10px] text-muted-foreground truncate">
                                    {item.label}
                                  </span>
                                </div>
                                {item.description && (
                                  <span className="text-[9px] text-muted-foreground/80 truncate">
                                    {item.description}
                                  </span>
                                )}
                              </div>
                              <Plus size={12} className="text-cyan-500 opacity-0 group-hover:opacity-100 shrink-0 transition-opacity" />
                            </button>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {/* Mapped Props List */}
      {entries.length === 0 ? (
        <div className="p-2.5 rounded-lg border border-dashed border-border/50 bg-muted/10 text-[10px] text-muted-foreground flex items-center justify-between gap-2">
          <span>
            Map <code className="font-mono">disabled</code>, <code className="font-mono">variant</code>, <code className="font-mono">className</code>, <code className="font-mono">data-*</code>, <code className="font-mono">aria-*</code>, or any custom prop.
          </span>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {entries.map(([propKey, binding]) => {
            const catalogEntry = getPropCatalogEntry(componentType, propKey);
            const category = catalogEntry?.category ?? inferCustomPropCategory(propKey);
            const isBooleanProp =
              catalogEntry?.valueType === "boolean" || binding.valueType === "boolean";
            const isEnumProp =
              catalogEntry?.valueType === "enum" && Boolean(catalogEntry.enumOptions?.length);

            return (
              <div
                key={propKey}
                className="flex flex-col gap-1.5 p-2.5 rounded-xl bg-muted/20 border border-border/50"
              >
                {/* Row Header */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <code className="font-mono text-[11px] font-semibold text-cyan-500 truncate">
                      {propKey}
                    </code>
                    <Badge
                      variant="outline"
                      className={cn("text-[8px] font-mono px-1 py-0", CATEGORY_BADGE_CLASSES[category])}
                    >
                      {propKey.startsWith("data-")
                        ? "data-*"
                        : propKey.startsWith("aria-")
                          ? "aria-*"
                          : catalogEntry?.valueType || binding.valueType || "string"}
                    </Badge>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {isBooleanProp && binding.mode === "store_var" && (
                      <Button
                        type="button"
                        variant={binding.inverted ? "default" : "outline"}
                        size="sm"
                        onClick={() => handleUpdateProp(propKey, { inverted: !binding.inverted })}
                        title="Invert boolean condition (!NOT)"
                        className="h-5 px-1.5 font-mono text-[9px] cursor-pointer"
                      >
                        ! NOT
                      </Button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemoveProp(propKey)}
                      className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                      title={`Remove ${propKey}`}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>

                {/* Value Mapper */}
                <StateStoreVariablePicker
                  valueBinding={binding.value}
                  storeName={binding.storeName}
                  storeId={binding.storeId}
                  mode={binding.mode}
                  stateStores={stateStores}
                  expectedType={
                    isBooleanProp
                      ? "boolean"
                      : binding.valueType === "number"
                        ? "number"
                        : "any"
                  }
                  placeholder={catalogEntry?.placeholder || `Value for ${propKey}...`}
                  renderInlineEditor={
                    isEnumProp && catalogEntry?.enumOptions
                      ? ({ value, onChange }) => (
                          <Select
                            value={value || catalogEntry.defaultValue || catalogEntry.enumOptions![0]?.value}
                            onValueChange={onChange}
                          >
                            <SelectTrigger className="h-8 text-xs bg-background font-mono">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {catalogEntry.enumOptions!.map((opt) => (
                                <SelectItem key={opt.value} value={opt.value} className="text-xs font-mono">
                                  {opt.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )
                      : isBooleanProp
                        ? ({ value, onChange }) => (
                            <Select
                              value={value === "false" ? "false" : "true"}
                              onValueChange={onChange}
                            >
                              <SelectTrigger className="h-8 text-xs bg-background font-mono">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="true" className="text-xs font-mono">
                                  true
                                </SelectItem>
                                <SelectItem value="false" className="text-xs font-mono">
                                  false
                                </SelectItem>
                              </SelectContent>
                            </Select>
                          )
                        : undefined
                  }
                  onChange={(res) => {
                    handleUpdateProp(propKey, {
                      mode: res.mode,
                      value: res.valueBinding,
                      storeName: res.storeName,
                      storeId: res.storeId,
                      ...(res.mode !== "store_var" ? { inverted: false } : {}),
                    });
                  }}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
AdditionalPropsMappingSection.displayName = "AdditionalPropsMappingSection";
