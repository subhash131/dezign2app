"use client";

import React from "react";
import { LocalInput } from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/common/LocalInput";
import { Label } from "@workspace/ui/components/label";

export interface PaddingSides {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const PADDING_SIDES: ReadonlyArray<{ key: keyof PaddingSides; label: string }> = [
  { key: "top", label: "Top" },
  { key: "right", label: "Right" },
  { key: "bottom", label: "Bottom" },
  { key: "left", label: "Left" },
];

const ZERO_PADDING: PaddingSides = { top: 0, right: 0, bottom: 0, left: 0 };

function parsePaddingTokenToPx(token: string): number {
  const trimmed = token.trim().toLowerCase();
  if (!trimmed) return 0;
  // Matches the existing bare-integer convention in styleConfigToReactStyle / cssModuleGenerator.
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 4;
  }
  const value = Number.parseFloat(trimmed);
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (trimmed.endsWith("rem") || trimmed.endsWith("em")) {
    return Math.round(value * 16);
  }
  return value;
}

/** Parses a CSS padding shorthand string (1–4 values) into numeric px sides. */
export function parseCssPaddingToSides(raw?: string): PaddingSides {
  if (!raw || !raw.trim()) return ZERO_PADDING;
  const tokens = raw.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return ZERO_PADDING;
  const values = tokens.map(parsePaddingTokenToPx);
  const [a = 0, b = a, c = a, d = b] = values;
  return { top: a, right: b, bottom: c, left: d };
}

/** Formats 4 numeric px padding sides into an explicit CSS padding shorthand string. */
export function formatSidesToCssPadding(sides: PaddingSides): string {
  return `${sides.top}px ${sides.right}px ${sides.bottom}px ${sides.left}px`;
}

interface InspectorPaddingInputsProps {
  value: PaddingSides;
  onChange: (next: PaddingSides) => void;
}

export function InspectorPaddingInputs({
  value,
  onChange,
}: InspectorPaddingInputsProps) {
  return (
    <div className="space-y-1">
      <Label className="text-[10px] text-muted-foreground">
        Padding (T / R / B / L px)
      </Label>
      <div className="grid grid-cols-4 gap-1">
        {PADDING_SIDES.map(({ key, label }) => (
          <LocalInput
            key={key}
            type="number"
            min={0}
            aria-label={`Padding ${key}`}
            title={`${label} (px)`}
            value={value[key]}
            onChange={(e) =>
              onChange({
                ...value,
                [key]: Math.max(0, Number(e.target.value) || 0),
              })
            }
            className="h-6 text-[10px] font-mono px-1.5"
          />
        ))}
      </div>
    </div>
  );
}
