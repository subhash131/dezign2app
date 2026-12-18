"use client";

import React from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { cn } from "@workspace/ui/lib/utils";

export const NONE_SELECT_VALUE = "__none__";

export interface InspectorSelectOption {
  value: string;
  label: string;
}

export function InspectorSelect({
  value,
  onValueChange,
  options,
  placeholder,
  className,
  title,
  disabled,
}: {
  value: string;
  onValueChange: (value: string) => void;
  options: readonly InspectorSelectOption[];
  placeholder?: string;
  className?: string;
  title?: string;
  disabled?: boolean;
}) {
  return (
    <Select value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectTrigger
        disabled={disabled}
        className={cn("w-full bg-background px-2 text-xs", className)}
        title={title}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((opt) => (
          <SelectItem key={opt.value} value={opt.value} className="text-xs">
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
