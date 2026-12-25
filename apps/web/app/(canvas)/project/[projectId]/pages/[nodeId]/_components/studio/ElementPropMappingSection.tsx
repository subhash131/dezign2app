"use client";

import React, { useState } from "react";
import { Plus, Repeat, X } from "lucide-react";
import type { StudioComponentNode, StudioNode } from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  collectLoopItemBindableElements,
  findExistingLoopItemMappings,
  type ExistingElementMapping,
  type MappingPropOption,
  type StudioElementOption,
} from "./studioDataMappingUtils";

export interface ElementPropMappingSectionProps {
  itemLabel: string;
  elements: StudioElementOption[];
  existingMappings: ExistingElementMapping[];
  isDraftOpen: boolean;
  draftElementId: string;
  isArray?: boolean;
  isObject?: boolean;
  fieldSuggestions?: string[];
  showSectionNames?: boolean;
  emptyHint?: string;
  propPlaceholder?: string;
  onOpenDraft: () => void;
  onCloseDraft: () => void;
  onSelectDraftElement: (nodeId: string) => void;
  getPropOptionsForElement: (node: StudioNode) => MappingPropOption[];
  onSelectProp: (node: StudioNode, propKey: string, fieldPath?: string) => void;
  onUnbind: (node: StudioNode, propKey: string) => void;
  onBindLoopItemProp?: (
    targetNode: StudioComponentNode,
    propKey: string,
    itemAlias: string,
    fieldPath?: string,
    useIndex?: boolean,
  ) => void;
  onUnbindLoopItemProp?: (targetNode: StudioComponentNode, propKey: string) => void;
  onUpdateRepeatKey?: (repeatNode: StudioNode, keyField: string | undefined) => void;
  onHoverNode?: (nodeId: string | null) => void;
}

/**
 * 3-step element & prop mapping UI rendered inside Data & Actions cards:
 * 1. Mapping section header with a `+` button
 * 2. Element dropdown (hovering items highlights the component/tag on the canvas)
 * 3. Prop/event dropdown for the chosen element
 */
export function ElementPropMappingSection({
  itemLabel,
  elements,
  existingMappings,
  isDraftOpen,
  draftElementId,
  isArray = false,
  isObject = false,
  fieldSuggestions = [],
  showSectionNames = false,
  emptyHint = "No UI elements available",
  propPlaceholder = "Select prop...",
  onOpenDraft,
  onCloseDraft,
  onSelectDraftElement,
  getPropOptionsForElement,
  onSelectProp,
  onUnbind,
  onBindLoopItemProp,
  onUnbindLoopItemProp,
  onUpdateRepeatKey,
  onHoverNode,
}: ElementPropMappingSectionProps) {
  const [draftFieldPath, setDraftFieldPath] = useState("");
  const [loopDraft, setLoopDraft] = useState<{
    repeatNodeId: string;
    targetElementId: string;
    fieldPath: string;
    useIndex: boolean;
  } | null>(null);

  const selectedDraftElement = draftElementId
    ? elements.find((el) => el.id === draftElementId) ?? null
    : null;

  const propOptionsForDraft = selectedDraftElement
    ? getPropOptionsForElement(selectedDraftElement.node)
    : [];

  return (
    <div className="pt-1.5 mt-1 border-t border-border/40 space-y-1.5">
      {/* Step 1: Mapping section with a plus button */}
      <div className="flex items-center justify-between gap-1">
        <span className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
          Mapping{existingMappings.length > 0 ? ` (${existingMappings.length})` : ""}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={elements.length === 0}
          onClick={() => {
            onHoverNode?.(null);
            if (isDraftOpen) {
              onCloseDraft();
            } else {
              onOpenDraft();
            }
          }}
          aria-label={`Add mapping for ${itemLabel}`}
          title={
            elements.length === 0
              ? emptyHint
              : `Add element mapping for ${itemLabel}`
          }
          className="h-5 w-5 p-0 rounded hover:bg-violet-500/15 hover:text-violet-600 dark:hover:text-violet-300"
        >
          <Plus className="w-3 h-3" />
        </Button>
      </div>

      {/* Active mappings list */}
      {existingMappings.length > 0 && (
        <div className="space-y-1">
          {existingMappings.map((m) => {
            const isRepeatMapping =
              m.propKey === "special:repeat" && Boolean(m.node.repeat?.enabled);
            const isArrayScalarMismatch =
              isArray &&
              !isRepeatMapping &&
              !m.fieldPath &&
              m.propKey.startsWith("prop:") &&
              m.propKey !== "prop:rows" &&
              m.propKey !== "prop:messages" &&
              m.propKey !== "prop:options";
            const itemAlias = m.node.repeat?.itemAlias || "item";
            const loopTargets = isRepeatMapping
              ? collectLoopItemBindableElements(m.node)
              : [];
            const loopMappings = isRepeatMapping
              ? findExistingLoopItemMappings(m.node, itemAlias)
              : [];
            const isLoopDraftOpen =
              isRepeatMapping && loopDraft?.repeatNodeId === m.node.id;
            const activeLoopTarget = isLoopDraftOpen
              ? loopTargets.find((t) => t.id === loopDraft.targetElementId) ??
                (loopTargets.length === 1 ? loopTargets[0] : null)
              : null;

            return (
              <div key={`${m.node.id}:${m.propKey}`} className="space-y-1">
                <div
                  onMouseEnter={() => onHoverNode?.(m.node.id)}
                  onMouseLeave={() => onHoverNode?.(null)}
                  className={cnChip(isRepeatMapping, isArrayScalarMismatch)}
                >
                  <div className="min-w-0 flex items-center gap-1 truncate">
                    <span className="font-medium text-foreground truncate">
                      {m.elementLabel}
                    </span>
                    <span className="text-[9px] font-mono text-muted-foreground shrink-0">
                      &lt;{m.elementTag}&gt;
                    </span>
                    <span
                      className={
                        isRepeatMapping
                          ? "font-mono text-emerald-600 dark:text-emerald-300 shrink-0 inline-flex items-center gap-0.5"
                          : isArrayScalarMismatch
                            ? "font-mono text-amber-600 dark:text-amber-300 shrink-0"
                            : "font-mono text-violet-600 dark:text-violet-300 shrink-0"
                      }
                    >
                      {isRepeatMapping && <Repeat className="w-2.5 h-2.5" />}
                      {m.fieldPath
                        ? `${/^\d+/.test(m.fieldPath) ? `[${m.fieldPath.replace(/^(\d+)/, "$1]")}` : `.${m.fieldPath}`} → ${m.propLabel}`
                        : `→ ${m.propLabel}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {isArrayScalarMismatch && (
                      <button
                        type="button"
                        onClick={() => {
                          onHoverNode?.(null);
                          onSelectProp(m.node, "special:repeat");
                        }}
                        title="Array bound directly to scalar prop. Convert to Repeat (.map) and bind item."
                        aria-label={`Convert ${m.elementLabel} ${m.propLabel} mapping to Repeat (.map)`}
                        className="px-1 py-0.5 rounded text-[9px] font-medium bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/25 cursor-pointer"
                      >
                        Use .map
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onHoverNode?.(null);
                        if (loopDraft?.repeatNodeId === m.node.id) {
                          setLoopDraft(null);
                        }
                        onUnbind(m.node, m.propKey);
                      }}
                      aria-label={`Remove ${m.propLabel} mapping on ${m.elementLabel}`}
                      title={`Remove ${m.propLabel} mapping on ${m.elementLabel}`}
                      className="p-0.5 rounded-full hover:bg-destructive/20 hover:text-destructive cursor-pointer transition-colors shrink-0"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                </div>

                {isRepeatMapping && onBindLoopItemProp && (
                  <div className="ml-2 pl-2 border-l border-emerald-500/35 space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[9px] font-mono text-emerald-600 dark:text-emerald-300">
                        item ({itemAlias}) → props
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (isLoopDraftOpen) {
                            setLoopDraft(null);
                          } else {
                            setLoopDraft({
                              repeatNodeId: m.node.id,
                              targetElementId:
                                loopTargets.length === 1 ? loopTargets[0]!.id : "",
                              fieldPath: "",
                              useIndex: false,
                            });
                          }
                        }}
                        aria-label={
                          isLoopDraftOpen
                            ? `Done mapping loop items for ${m.elementLabel}`
                            : `Map loop item for ${m.elementLabel}`
                        }
                        className="text-[9px] font-medium px-1.5 py-0.5 rounded border border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                      >
                        {isLoopDraftOpen ? "Done" : "+ Map item"}
                      </button>
                    </div>

                    {onUpdateRepeatKey && (
                      <div className="flex items-center justify-between gap-1 px-1.5 py-0.5 rounded border border-border/50 bg-background/50 text-[9px] font-mono">
                        <span className="truncate text-muted-foreground">
                          key=
                          <span className="text-foreground">
                            {m.node.repeat?.keyField === "$item"
                              ? itemAlias
                              : m.node.repeat?.keyField
                                ? `${itemAlias}.${m.node.repeat.keyField}`
                                : `${itemAlias}Idx`}
                          </span>
                        </span>
                        {m.node.repeat?.keyField && (
                          <button
                            type="button"
                            onClick={() => onUpdateRepeatKey(m.node, undefined)}
                            aria-label={`Reset key to index for ${m.elementLabel}`}
                            title="Reset React key to loop index"
                            className="p-0.5 rounded-full hover:bg-destructive/20 hover:text-destructive cursor-pointer shrink-0"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                    )}

                    {loopMappings.map((lm) => (
                      <div
                        key={`loop:${lm.node.id}:${lm.propKey}`}
                        onMouseEnter={() => onHoverNode?.(lm.node.id)}
                        onMouseLeave={() => onHoverNode?.(null)}
                        className="flex items-center justify-between gap-1 px-1.5 py-0.5 rounded border border-emerald-500/25 bg-emerald-500/5 text-[9px]"
                      >
                        <span className="truncate font-mono">
                          {lm.useIndex
                            ? `${lm.itemAlias}Idx`
                            : lm.fieldPath
                              ? `${lm.itemAlias}.${lm.fieldPath}`
                              : lm.itemAlias}{" "}
                          → {lm.elementLabel}.{lm.propLabel}
                        </span>
                        {onUnbindLoopItemProp && (
                          <button
                            type="button"
                            onClick={() => {
                              onHoverNode?.(null);
                              onUnbindLoopItemProp(lm.node, lm.propKey);
                            }}
                            aria-label={`Remove loop item mapping ${lm.propLabel} on ${lm.elementLabel}`}
                            className="p-0.5 rounded-full hover:bg-destructive/20 hover:text-destructive cursor-pointer shrink-0"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                    ))}

                    {isLoopDraftOpen && (
                      <div className="rounded border border-emerald-500/30 bg-background/80 p-1.5 space-y-1">
                        {loopTargets.length > 1 && (
                          <Select
                            value={loopDraft.targetElementId}
                            onOpenChange={(open) => {
                              if (!open) onHoverNode?.(null);
                            }}
                            onValueChange={(val) => {
                              onHoverNode?.(null);
                              setLoopDraft((prev) =>
                                prev ? { ...prev, targetElementId: val } : prev,
                              );
                            }}
                          >
                            <SelectTrigger
                              className="h-6 px-2 text-[10px] bg-background w-full"
                              aria-label={`Select loop target element for ${m.elementLabel}`}
                            >
                              <SelectValue placeholder="Select child element..." />
                            </SelectTrigger>
                            <SelectContent onMouseLeave={() => onHoverNode?.(null)}>
                              {loopTargets.map((t) => (
                                <SelectItem
                                  key={t.id}
                                  value={t.id}
                                  className="text-xs"
                                  onMouseEnter={() => onHoverNode?.(t.id)}
                                  onMouseLeave={() => onHoverNode?.(null)}
                                  onPointerEnter={() => onHoverNode?.(t.id)}
                                  onFocus={() => onHoverNode?.(t.id)}
                                >
                                  {t.label} &lt;{t.tag}&gt;
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}

                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setLoopDraft((prev) =>
                                prev
                                  ? { ...prev, useIndex: !prev.useIndex, fieldPath: "" }
                                  : prev,
                              )
                            }
                            className={
                              loopDraft.useIndex
                                ? "px-1.5 py-0.5 rounded text-[9px] font-mono border border-emerald-500/50 bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 cursor-pointer"
                                : "px-1.5 py-0.5 rounded text-[9px] font-mono border border-border/60 bg-background/60 text-muted-foreground hover:text-foreground cursor-pointer"
                            }
                          >
                            {itemAlias}Idx (index)
                          </button>
                          {!loopDraft.useIndex &&
                            fieldSuggestions.map((fp) => (
                              <button
                                key={fp}
                                type="button"
                                onClick={() =>
                                  setLoopDraft((prev) =>
                                    prev ? { ...prev, fieldPath: fp } : prev,
                                  )
                                }
                                className={
                                  loopDraft.fieldPath === fp
                                    ? "px-1.5 py-0.5 rounded text-[9px] font-mono border border-emerald-500/50 bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 cursor-pointer"
                                    : "px-1.5 py-0.5 rounded text-[9px] font-mono border border-border/60 bg-background/60 text-muted-foreground hover:text-foreground cursor-pointer"
                                }
                              >
                                .{fp}
                              </button>
                            ))}
                        </div>

                        {!loopDraft.useIndex && (
                          <Input
                            value={loopDraft.fieldPath}
                            onChange={(e) =>
                              setLoopDraft((prev) =>
                                prev ? { ...prev, fieldPath: e.target.value } : prev,
                              )
                            }
                            placeholder={`Optional field (blank for ${itemAlias} directly)`}
                            aria-label={`Loop item field path for ${m.elementLabel}`}
                            className="h-6 px-2 text-[10px] font-mono"
                          />
                        )}

                        <Select
                          value=""
                          disabled={!activeLoopTarget && !onUpdateRepeatKey}
                          onValueChange={(propKey) => {
                            if (!propKey) return;
                            const resetRowForNext = () =>
                              setLoopDraft({
                                repeatNodeId: m.node.id,
                                targetElementId:
                                  loopTargets.length === 1 ? loopTargets[0]!.id : "",
                                fieldPath: "",
                                useIndex: false,
                              });
                            if (propKey === "special:repeatKey" && onUpdateRepeatKey) {
                              const rawField = loopDraft.fieldPath.trim();
                              const normalizedField = rawField.startsWith(`${itemAlias}.`)
                                ? rawField.slice(itemAlias.length + 1)
                                : rawField;
                              const nextKey = loopDraft.useIndex
                                ? undefined
                                : normalizedField || "$item";
                              onUpdateRepeatKey(m.node, nextKey);
                              resetRowForNext();
                              return;
                            }
                            if (!activeLoopTarget) return;
                            onBindLoopItemProp(
                              activeLoopTarget.node,
                              propKey,
                              itemAlias,
                              loopDraft.fieldPath,
                              loopDraft.useIndex,
                            );
                            resetRowForNext();
                          }}
                        >
                          <SelectTrigger
                            className="h-6 px-2 text-[10px] bg-background w-full"
                            aria-label={`Select loop prop for ${m.elementLabel}`}
                          >
                            <SelectValue placeholder="Bind item to prop..." />
                          </SelectTrigger>
                          <SelectContent>
                            {onUpdateRepeatKey && (
                              <SelectItem value="special:repeatKey" className="text-xs">
                                React Key (loop key)
                              </SelectItem>
                            )}
                            {(activeLoopTarget?.props || []).map((opt) => (
                              <SelectItem key={opt.key} value={opt.key} className="text-xs">
                                {opt.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Steps 2 & 3: Select Element -> Select Prop */}
      {isDraftOpen && (
        <div className="rounded border border-border/70 bg-background/80 p-1.5 space-y-1.5">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[9px] font-medium text-muted-foreground">
              Select element &amp; prop
            </span>
            <button
              type="button"
              onClick={() => {
                onHoverNode?.(null);
                onCloseDraft();
              }}
              aria-label={`Cancel mapping for ${itemLabel}`}
              className="p-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          </div>

          {/* Step 2: Select the element (hover highlights on canvas) */}
          <Select
            value={draftElementId}
            onOpenChange={(open) => {
              if (!open) onHoverNode?.(null);
            }}
            onValueChange={(nodeId) => {
              onHoverNode?.(null);
              if (nodeId) onSelectDraftElement(nodeId);
            }}
          >
            <SelectTrigger
              className="h-6 px-2 text-[10px] bg-background w-full"
              aria-label={`Select element for ${itemLabel}`}
            >
              <SelectValue placeholder="Select element..." />
            </SelectTrigger>
            <SelectContent onMouseLeave={() => onHoverNode?.(null)}>
              {elements.map((el) => (
                <SelectItem
                  key={el.id}
                  value={el.id}
                  className="text-xs"
                  onMouseEnter={() => onHoverNode?.(el.id)}
                  onMouseLeave={() => onHoverNode?.(null)}
                  onPointerEnter={() => onHoverNode?.(el.id)}
                  onFocus={() => onHoverNode?.(el.id)}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="truncate font-medium">{el.label}</span>
                    <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                      &lt;{el.tag}&gt;
                    </span>
                    {showSectionNames && el.sectionName && (
                      <span className="text-[9px] text-muted-foreground/80 shrink-0">
                        · {el.sectionName}
                      </span>
                    )}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {(isArray || isObject || fieldSuggestions.length > 0) &&
            selectedDraftElement?.node.nodeType === "component" && (
              <div className="space-y-1">
                {isArray && (
                  <div className="flex flex-wrap gap-1">
                    {["0", "1", "2"].map((idxStr) => {
                      const suggested =
                        fieldSuggestions.length > 0
                          ? `${idxStr}.${fieldSuggestions[0]}`
                          : idxStr;
                      return (
                        <button
                          key={idxStr}
                          type="button"
                          onClick={() => setDraftFieldPath(suggested)}
                          className={
                            draftFieldPath === suggested
                              ? "px-1.5 py-0.5 rounded text-[9px] font-mono border border-cyan-500/50 bg-cyan-500/20 text-cyan-600 dark:text-cyan-300 cursor-pointer"
                              : "px-1.5 py-0.5 rounded text-[9px] font-mono border border-border/60 bg-background/60 text-muted-foreground hover:text-foreground cursor-pointer"
                          }
                        >
                          [{idxStr}]
                          {fieldSuggestions.length > 0 ? `.${fieldSuggestions[0]}` : ""}
                        </button>
                      );
                    })}
                  </div>
                )}
                {fieldSuggestions.length > 0 && !isArray && (
                  <div className="flex flex-wrap gap-1">
                    {fieldSuggestions.map((fp) => (
                      <button
                        key={fp}
                        type="button"
                        onClick={() => setDraftFieldPath(fp)}
                        className={
                          draftFieldPath === fp
                            ? "px-1.5 py-0.5 rounded text-[9px] font-mono border border-amber-500/50 bg-amber-500/20 text-amber-600 dark:text-amber-300 cursor-pointer"
                            : "px-1.5 py-0.5 rounded text-[9px] font-mono border border-border/60 bg-background/60 text-muted-foreground hover:text-foreground cursor-pointer"
                        }
                      >
                        .{fp}
                      </button>
                    ))}
                  </div>
                )}
                <Input
                  value={draftFieldPath}
                  onChange={(e) => setDraftFieldPath(e.target.value)}
                  placeholder={
                    isArray
                      ? "Index / path (e.g. 0 or 0.name; blank for .map)"
                      : "Optional object field (e.g. name, profile.email)"
                  }
                  aria-label={
                    isArray
                      ? `Index or field path for ${itemLabel}`
                      : `Object field path for ${itemLabel}`
                  }
                  className="h-6 px-2 text-[10px] font-mono"
                />
              </div>
            )}

          {/* Step 3: Select the prop */}
          <Select
            value=""
            disabled={!selectedDraftElement || propOptionsForDraft.length === 0}
            onValueChange={(propKey) => {
              if (!propKey || !selectedDraftElement) return;
              const fp = draftFieldPath.trim() || undefined;
              onSelectProp(selectedDraftElement.node, propKey, fp);
              setDraftFieldPath("");
            }}
          >
            <SelectTrigger
              className="h-6 px-2 text-[10px] bg-background w-full"
              aria-label={`Select prop for ${itemLabel}`}
            >
              <SelectValue placeholder={propPlaceholder} />
            </SelectTrigger>
            <SelectContent>
              {propOptionsForDraft.map((opt) => (
                <SelectItem key={opt.key} value={opt.key} className="text-xs">
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </div>
  );
}

function cnChip(isRepeatMapping: boolean, isMismatch: boolean = false): string {
  if (isRepeatMapping) {
    return "flex items-center justify-between gap-1.5 px-1.5 py-0.5 rounded border border-emerald-500/35 bg-emerald-500/10 text-[10px]";
  }
  if (isMismatch) {
    return "flex items-center justify-between gap-1.5 px-1.5 py-0.5 rounded border border-amber-500/45 bg-amber-500/10 text-[10px]";
  }
  return "flex items-center justify-between gap-1.5 px-1.5 py-0.5 rounded border border-violet-500/30 bg-violet-500/10 text-[10px]";
}
