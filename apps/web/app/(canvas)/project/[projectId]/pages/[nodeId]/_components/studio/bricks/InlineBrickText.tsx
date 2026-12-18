"use client";

import React, { useState } from "react";
import { cn } from "@workspace/ui/lib/utils";
import type { StudioBrickRenderContext } from "./brickRendererTypes";

export interface InlineBrickTextProps {
  ctx: StudioBrickRenderContext;
  propKey: string;
  value: string;
  target?: "binding" | "label" | "propMapping" | "description";
  className?: string;
  inputClassName?: string;
  as?: "span" | "div";
  children?: React.ReactNode;
}

/**
 * Renders text inside a Studio brick that becomes inline-editable on
 * double-click in design mode, committing edits back to the StudioNode.
 */
export function InlineBrickText({
  ctx,
  propKey,
  value,
  target = "binding",
  className,
  inputClassName,
  as = "span",
  children,
}: InlineBrickTextProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  const canEdit = Boolean(!ctx.readOnly && !ctx.devicePreview && ctx.onUpdateNode && ctx.studioNode);

  if (editing && canEdit && ctx.studioNode && ctx.onUpdateNode) {
    const node = ctx.studioNode;
    const commit = () => {
      setEditing(false);
      const next = draft;
      if (target === "label") {
        ctx.onUpdateNode!(node.id, {
          label: next,
          name: next || node.name,
          ...(node.bindings?.label?.kind === "static"
            ? { bindings: { ...node.bindings, label: { kind: "static", value: next } } }
            : {}),
        });
      } else if (target === "propMapping") {
        ctx.onUpdateNode!(node.id, {
          propMappings: { ...node.propMappings, [propKey]: next },
          ...(node.bindings?.[propKey]?.kind === "static"
            ? { bindings: { ...node.bindings, [propKey]: { kind: "static", value: next } } }
            : {}),
        });
      } else if (target === "description") {
        ctx.onUpdateNode!(node.id, {
          description: next,
          bindings: { ...node.bindings, [propKey]: { kind: "static", value: next } },
        });
      } else {
        ctx.onUpdateNode!(node.id, {
          bindings: { ...node.bindings, [propKey]: { kind: "static", value: next } },
        });
      }
    };

    return (
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") commit();
          else if (e.key === "Escape") {
            setEditing(false);
            setDraft(value);
          }
        }}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className={cn(
          "w-full min-w-[40px] px-1 py-0.5 rounded border border-primary bg-background text-foreground text-xs outline-none",
          inputClassName,
        )}
      />
    );
  }

  const Tag = as;
  return (
    <Tag
      className={cn(canEdit && "cursor-text", className)}
      onDoubleClick={
        canEdit
          ? (e) => {
              e.stopPropagation();
              setDraft(value);
              setEditing(true);
            }
          : undefined
      }
      title={canEdit ? "Double-click to edit" : undefined}
    >
      {children ?? value}
    </Tag>
  );
}
