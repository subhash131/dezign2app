"use client";

import React from "react";
import { Plus, X } from "lucide-react";
import type { StudioNode } from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import type {
  ExistingElementMapping,
  MappingPropOption,
  StudioElementOption,
} from "./studioDataMappingUtils";

export interface ElementPropMappingSectionProps {
  itemLabel: string;
  elements: StudioElementOption[];
  existingMappings: ExistingElementMapping[];
  isDraftOpen: boolean;
  draftElementId: string;
  showSectionNames?: boolean;
  emptyHint?: string;
  propPlaceholder?: string;
  onOpenDraft: () => void;
  onCloseDraft: () => void;
  onSelectDraftElement: (nodeId: string) => void;
  getPropOptionsForElement: (node: StudioNode) => MappingPropOption[];
  onSelectProp: (node: StudioNode, propKey: string) => void;
  onUnbind: (node: StudioNode, propKey: string) => void;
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
  showSectionNames = false,
  emptyHint = "No UI elements available",
  propPlaceholder = "Select prop...",
  onOpenDraft,
  onCloseDraft,
  onSelectDraftElement,
  getPropOptionsForElement,
  onSelectProp,
  onUnbind,
  onHoverNode,
}: ElementPropMappingSectionProps) {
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
          {existingMappings.map((m) => (
            <div
              key={`${m.node.id}:${m.propKey}`}
              onMouseEnter={() => onHoverNode?.(m.node.id)}
              onMouseLeave={() => onHoverNode?.(null)}
              className="flex items-center justify-between gap-1.5 px-1.5 py-0.5 rounded border border-violet-500/30 bg-violet-500/10 text-[10px]"
            >
              <div className="min-w-0 flex items-center gap-1 truncate">
                <span className="font-medium text-foreground truncate">
                  {m.elementLabel}
                </span>
                <span className="text-[9px] font-mono text-muted-foreground shrink-0">
                  &lt;{m.elementTag}&gt;
                </span>
                <span className="font-mono text-violet-600 dark:text-violet-300 shrink-0">
                  → {m.propLabel}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onHoverNode?.(null);
                  onUnbind(m.node, m.propKey);
                }}
                aria-label={`Remove ${m.propLabel} mapping on ${m.elementLabel}`}
                title={`Remove ${m.propLabel} mapping on ${m.elementLabel}`}
                className="p-0.5 rounded-full hover:bg-destructive/20 hover:text-destructive cursor-pointer transition-colors shrink-0"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </div>
          ))}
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

          {/* Step 3: Select the prop */}
          <Select
            value=""
            disabled={!selectedDraftElement || propOptionsForDraft.length === 0}
            onValueChange={(propKey) => {
              if (!propKey || !selectedDraftElement) return;
              onSelectProp(selectedDraftElement.node, propKey);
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
