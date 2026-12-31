"use client";

import React, { useState } from "react";
import {
  resolveNodeBinding,
  type SectionComponentBinding,
  type StudioComponentNode,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import { ButtonGroup } from "@workspace/ui/components/button-group";
import { Input } from "@workspace/ui/components/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
  InputGroupTextarea,
} from "@workspace/ui/components/input-group";
import { Textarea } from "@workspace/ui/components/textarea";
import { Switch } from "@workspace/ui/components/switch";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { RadioGroup, RadioGroupItem } from "@workspace/ui/components/radio-group";
import { Slider } from "@workspace/ui/components/slider";
import { Toggle } from "@workspace/ui/components/toggle";
import { ToggleGroup, ToggleGroupItem } from "@workspace/ui/components/toggle-group";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@workspace/ui/components/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover";
import {
  AlertDialogAction,
  AlertDialogCancel,
} from "@workspace/ui/components/alert-dialog";
import { DialogClose } from "@workspace/ui/components/dialog";
import { Calendar as CalendarIcon, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, Minus } from "lucide-react";
import { StudioLucideIcon } from "../studioIcons";
import { cn } from "@workspace/ui/lib/utils";
import {
  readNestedFieldPath,
  writeNestedFieldPath,
} from "../workspace/studioPreviewExecutor";
import {
  resolvePreviewBinding,
  resolvePreviewBool,
  resolvePreviewNum,
} from "../studioBindingPreview";
import {
  StudioComboboxContext,
  StudioOtpContext,
  StudioRadioGroupContext,
  StudioSelectContext,
  type BrickCollectionOption,
  type StudioBrickRenderContext,
  type StudioPreviewRuntimeContextValue,
} from "./brickRendererTypes";

function resolveTwoWayStateTarget(
  source: StudioComponentNode | SectionComponentBinding,
  propKey: string,
): { stateName: string; storeName?: string; fieldPath?: string } | null {
  const pseudoNode =
    "nodeType" in source
      ? source
      : ({
          ...source,
          nodeType: "component",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
        } as StudioComponentNode);
  const resolved = resolveNodeBinding(pseudoNode, propKey);
  if (resolved?.kind === "state" && resolved.stateName) {
    return {
      stateName: resolved.stateName,
      storeName: resolved.storeName,
      fieldPath: resolved.fieldPath,
    };
  }
  return null;
}

function getTextControlRuntimeProps(params: {
  source: StudioComponentNode | SectionComponentBinding;
  studioNode?: StudioComponentNode;
  devicePreview: boolean;
  runtime: StudioPreviewRuntimeContextValue | null;
}) {
  const { source, studioNode, devicePreview, runtime } = params;
  if (!devicePreview || !runtime) return {};
  const target = resolveTwoWayStateTarget(source, "value");
  const baseVal = target
    ? runtime.getStateValue(target.stateName, target.storeName)
    : undefined;
  const liveVal = target
    ? target.fieldPath
      ? readNestedFieldPath(baseVal, target.fieldPath)
      : baseVal
    : undefined;
  const boundPreview = !target
    ? resolvePreviewBinding(source, "value", "", runtime)
    : undefined;
  return {
    ...(target
      ? { value: liveVal === undefined || liveVal === null ? "" : String(liveVal) }
      : boundPreview?.isBound && boundPreview.rawValue !== undefined
        ? { defaultValue: boundPreview.text }
        : {}),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const nextVal = e.target.value;
      if (target) {
        if (target.fieldPath) {
          const fieldPath = target.fieldPath;
          runtime.setStateValue(
            target.stateName,
            (cur: unknown) => writeNestedFieldPath(cur, fieldPath, nextVal),
            target.storeName,
          );
        } else {
          runtime.setStateValue(target.stateName, nextVal, target.storeName);
        }
      }
      if (studioNode) {
        runtime.triggerNodeEvent(studioNode, "change", { value: nextVal });
      }
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.key === "Enter" && studioNode) {
        const curBase = target
          ? runtime.getStateValue(target.stateName, target.storeName)
          : undefined;
        const curVal = target
          ? target.fieldPath
            ? readNestedFieldPath(curBase, target.fieldPath)
            : curBase
          : e.currentTarget.value;
        runtime.triggerNodeEvent(studioNode, "submit", {
          value: curVal,
        });
      }
    },
  };
}
import { InlineBrickText } from "./InlineBrickText";

function InteractiveComposableOtp({
  maxLength,
  otpPattern,
  disabled,
  devicePreview,
  children,
}: {
  maxLength: number;
  otpPattern: "default" | "digits" | "digits_and_chars";
  disabled: boolean;
  devicePreview: boolean;
  children: React.ReactNode;
}) {
  const [value, setValue] = useState("");
  const [focused, setFocused] = useState(false);

  const handleChange = (raw: string) => {
    let filtered = raw;
    if (otpPattern === "digits") {
      filtered = raw.replace(/\D/g, "");
    } else if (otpPattern === "digits_and_chars") {
      filtered = raw.replace(/[^a-zA-Z0-9]/g, "");
    }
    setValue(filtered.slice(0, maxLength));
  };

  return (
    <StudioOtpContext.Provider
      value={{
        inOtp: true,
        value,
        activeIndex: focused ? Math.min(value.length, maxLength - 1) : -1,
      }}
    >
      <div
        data-slot="input-otp"
        data-disabled={disabled ? "true" : undefined}
        className={cn(
          "cn-input-otp relative flex items-center gap-2",
          disabled && "opacity-50 pointer-events-none",
        )}
      >
        {children}
        {devicePreview && !disabled && (
          <input
            type="text"
            inputMode={otpPattern === "digits" ? "numeric" : "text"}
            maxLength={maxLength}
            value={value}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={(e) => handleChange(e.target.value)}
            aria-label="OTP Input"
            className="absolute inset-0 opacity-0 cursor-text"
          />
        )}
      </div>
    </StudioOtpContext.Provider>
  );
}

function InteractiveComposableCombobox({
  defaultValue,
  multiple,
  children,
}: {
  defaultValue: string;
  multiple: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(defaultValue);
  const [selectedValues, setSelectedValues] = useState<string[]>(
    defaultValue ? [defaultValue] : [],
  );
  const [query, setQuery] = useState("");

  const onToggleOpen = React.useCallback(() => {
    setOpen((prev) => !prev);
  }, []);

  const onSelectValue = React.useCallback(
    (nextVal: string, nextLabel?: string) => {
      if (multiple) {
        setSelectedValues((prev) =>
          prev.includes(nextVal) ? prev.filter((v) => v !== nextVal) : [...prev, nextVal],
        );
      } else {
        setValue(nextVal);
        setQuery(nextLabel ?? nextVal);
        setOpen(false);
      }
    },
    [multiple],
  );

  const onClearValue = React.useCallback(() => {
    setValue("");
    setSelectedValues([]);
    setQuery("");
  }, []);

  return (
    <StudioComboboxContext.Provider
      value={{
        inCombobox: true,
        open,
        value,
        query,
        multiple,
        selectedValues,
        onToggleOpen,
        onSetOpen: setOpen,
        onSetQuery: setQuery,
        onSelectValue,
        onClearValue,
      }}
    >
      <div data-slot="combobox" className="relative w-full flex flex-col gap-1">
        {children}
      </div>
    </StudioComboboxContext.Provider>
  );
}

function InteractiveComposableRadioGroup({
  defaultValue,
  orientation,
  disabled,
  devicePreview,
  children,
}: {
  defaultValue: string;
  orientation: "vertical" | "horizontal";
  disabled: boolean;
  devicePreview: boolean;
  children: React.ReactNode;
}) {
  const [value, setValue] = useState(defaultValue);
  React.useEffect(() => {
    setValue(defaultValue);
  }, [defaultValue]);

  return (
    <StudioRadioGroupContext.Provider
      value={{
        inRadioGroup: true,
        value,
        onSelectValue: setValue,
      }}
    >
      <RadioGroup
        value={devicePreview ? undefined : value}
        defaultValue={devicePreview ? defaultValue : undefined}
        onValueChange={devicePreview ? setValue : undefined}
        orientation={orientation}
        disabled={disabled}
        className={cn(orientation === "horizontal" && "flex flex-row items-center gap-4")}
      >
        {children}
      </RadioGroup>
    </StudioRadioGroupContext.Provider>
  );
}

function PreviewSwitch({
  initialChecked,
  controlledChecked,
  onRuntimeChange,
  size,
  disabled,
  invalid,
  devicePreview,
  badgeToken,
}: {
  initialChecked: boolean;
  controlledChecked?: boolean;
  onRuntimeChange?: (next: boolean) => void;
  size: "sm" | "default";
  disabled: boolean;
  invalid: boolean;
  devicePreview: boolean;
  badgeToken?: string;
}) {
  const [checked, setChecked] = useState(initialChecked);
  React.useEffect(() => {
    setChecked(initialChecked);
  }, [initialChecked]);

  if (devicePreview) {
    const checkedProps =
      controlledChecked !== undefined
        ? { checked: controlledChecked }
        : { defaultChecked: initialChecked };
    return (
      <Switch
        size={size}
        {...checkedProps}
        onCheckedChange={onRuntimeChange}
        disabled={disabled}
        aria-invalid={invalid || undefined}
      />
    );
  }

  return (
    <div
      className="inline-flex items-center gap-1.5"
      onClick={!disabled ? () => setChecked((prev) => !prev) : undefined}
    >
      <Switch
        size={size}
        checked={checked}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        className="pointer-events-none"
      />
      {badgeToken && (
        <span className="text-[9px] font-mono text-sky-400 shrink-0">{badgeToken}</span>
      )}
    </div>
  );
}

function PreviewCheckbox({
  initialChecked,
  controlledChecked,
  onRuntimeChange,
  disabled,
  invalid,
  devicePreview,
  badgeToken,
}: {
  initialChecked: boolean;
  controlledChecked?: boolean;
  onRuntimeChange?: (next: boolean) => void;
  disabled: boolean;
  invalid: boolean;
  devicePreview: boolean;
  badgeToken?: string;
}) {
  const [checked, setChecked] = useState(initialChecked);
  React.useEffect(() => {
    setChecked(initialChecked);
  }, [initialChecked]);

  if (devicePreview) {
    const checkedProps =
      controlledChecked !== undefined
        ? { checked: controlledChecked }
        : { defaultChecked: initialChecked };
    return (
      <Checkbox
        {...checkedProps}
        onCheckedChange={
          onRuntimeChange ? (v) => onRuntimeChange(Boolean(v)) : undefined
        }
        disabled={disabled}
        aria-invalid={invalid || undefined}
      />
    );
  }

  return (
    <div
      className="inline-flex items-center gap-1.5"
      onClick={!disabled ? () => setChecked((prev) => !prev) : undefined}
    >
      <Checkbox
        checked={checked}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        className="pointer-events-none"
      />
      {badgeToken && (
        <span className="text-[9px] font-mono text-sky-400 shrink-0">{badgeToken}</span>
      )}
    </div>
  );
}

function InteractiveComposableSelect({
  defaultValue,
  devicePreview,
  children,
}: {
  defaultValue: string;
  devicePreview: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(defaultValue);

  const onToggleOpen = React.useCallback(() => {
    setOpen((prev) => !prev);
  }, []);

  const onSelectValue = React.useCallback((nextVal: string) => {
    setValue(nextVal);
    setOpen(false);
  }, []);

  return (
    <StudioSelectContext.Provider
      value={{
        inSelect: true,
        open,
        value,
        onToggleOpen,
        onSelectValue,
      }}
    >
      {devicePreview ? (
        <Select value={value || undefined} onValueChange={onSelectValue}>
          {children}
        </Select>
      ) : (
        <Select value={value || undefined} open={false}>
          <div data-slot="select" className="relative w-full flex flex-col gap-1">
            {children}
          </div>
        </Select>
      )}
    </StudioSelectContext.Provider>
  );
}

function PreviewOtpInput({
  length,
  devicePreview,
  labelText,
  badgeToken,
}: {
  length: number;
  devicePreview: boolean;
  labelText: string;
  badgeToken?: string;
}) {
  const [digits, setDigits] = useState("");
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  return (
    <div className="w-full h-full flex flex-col justify-center gap-1.5">
      <div className="flex items-center justify-between gap-1">
        <span className="text-[11px] font-medium text-foreground/80 truncate">{labelText}</span>
        {!devicePreview && badgeToken && (
          <span className="text-[9px] font-mono text-sky-400">{badgeToken}</span>
        )}
      </div>
      <div
        className={cn("relative flex items-center", !devicePreview && "pointer-events-none")}
        onClick={devicePreview ? () => inputRef.current?.focus() : undefined}
      >
        {devicePreview && (
          <input
            ref={inputRef}
            type="text"
            inputMode="numeric"
            maxLength={length}
            value={digits}
            onChange={(e) => setDigits(e.target.value.slice(0, length))}
            aria-label={labelText}
            className="sr-only"
          />
        )}
        {Array.from({ length }).map((_, idx) => {
          const ch = devicePreview ? digits[idx] ?? "" : "•";
          return (
            <div
              key={idx}
              className="size-7 border-y border-r first:border-l first:rounded-l-md last:rounded-r-md border-input bg-input/20 flex items-center justify-center text-xs font-mono text-foreground"
            >
              {ch || (devicePreview ? "" : "•")}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PreviewCombobox({
  labelText,
  placeholder,
  badgeToken,
  options,
  devicePreview,
}: {
  labelText: string;
  placeholder: string;
  badgeToken?: string;
  options: BrickCollectionOption[];
  devicePreview: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [selectedValue, setSelectedValue] = useState<string>("");
  const selectedLabel = options.find((o) => o.value === selectedValue)?.label;

  return (
    <div className="w-full h-full flex flex-col justify-center gap-1">
      <div className="flex items-center justify-between gap-1">
        <span className="text-[11px] font-medium text-foreground/80 truncate">{labelText}</span>
        {!devicePreview && badgeToken && (
          <span className="text-[9px] font-mono text-sky-400 truncate">{badgeToken}</span>
        )}
      </div>
      {devicePreview ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="h-8 px-2.5 rounded-md border border-input bg-input/20 hover:bg-input/35 flex items-center justify-between text-xs text-foreground cursor-pointer transition-colors"
            >
              <span className={cn("truncate", !selectedLabel && "text-muted-foreground")}>
                {selectedLabel || placeholder}
              </span>
              <ChevronsUpDown className="w-3.5 h-3.5 opacity-60 shrink-0" />
            </button>
          </PopoverTrigger>
          <PopoverContent className="p-1 w-48" align="start">
            <div className="flex flex-col gap-0.5">
              {options.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setSelectedValue(opt.value);
                    setOpen(false);
                  }}
                  className="flex items-center justify-between px-2 py-1.5 rounded text-xs hover:bg-accent hover:text-accent-foreground text-left cursor-pointer"
                >
                  <span className="truncate">{opt.label}</span>
                  {selectedValue === opt.value && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      ) : (
        <div className="h-8 px-2.5 rounded-md border border-input bg-input/20 flex items-center justify-between text-xs text-muted-foreground pointer-events-none">
          <span className="truncate">{placeholder}</span>
          <ChevronsUpDown className="w-3.5 h-3.5 opacity-60 shrink-0" />
        </div>
      )}
    </div>
  );
}

function PreviewCalendar({
  mode,
  captionLayout,
  showWeekNumber,
  showOutsideDays,
  buttonVariant,
  disabled,
  badgeToken,
  devicePreview,
}: {
  mode: "single" | "range" | "multiple";
  captionLayout: "label" | "dropdown" | "dropdown-months" | "dropdown-years";
  showWeekNumber: boolean;
  showOutsideDays: boolean;
  buttonVariant: "ghost" | "outline" | "default" | "secondary";
  disabled: boolean;
  badgeToken?: string;
  devicePreview: boolean;
}) {
  const [selectedDay, setSelectedDay] = useState(9);
  const [rangeEndDay, setRangeEndDay] = useState(12);
  const [multipleDays, setMultipleDays] = useState<number[]>([9, 14]);
  const [monthIdx, setMonthIdx] = useState(11);
  const [year, setYear] = useState(2026);
  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  const weekdays = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
  // 3-week preview grid: 2 leading outside days (29, 30), days 1..16, 3 trailing outside days (1, 2, 3)
  const weeks = [
    {
      wk: 49,
      days: [
        { day: 29, outside: true },
        { day: 30, outside: true },
        { day: 1, outside: false },
        { day: 2, outside: false },
        { day: 3, outside: false },
        { day: 4, outside: false },
        { day: 5, outside: false },
      ],
    },
    {
      wk: 50,
      days: [
        { day: 6, outside: false },
        { day: 7, outside: false },
        { day: 8, outside: false },
        { day: 9, outside: false },
        { day: 10, outside: false },
        { day: 11, outside: false },
        { day: 12, outside: false },
      ],
    },
    {
      wk: 51,
      days: [
        { day: 13, outside: false },
        { day: 14, outside: false },
        { day: 15, outside: false },
        { day: 16, outside: false },
        { day: 1, outside: true },
        { day: 2, outside: true },
        { day: 3, outside: true },
      ],
    },
  ];

  const handleDayClick = (day: number) => {
    if (!devicePreview || disabled) return;
    if (mode === "single") {
      setSelectedDay(day);
    } else if (mode === "range") {
      if (day < selectedDay || selectedDay !== rangeEndDay) {
        setSelectedDay(day);
        setRangeEndDay(day);
      } else {
        setRangeEndDay(day);
      }
    } else {
      setMultipleDays((prev) =>
        prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day],
      );
    }
  };

  const isDaySelected = (day: number) => {
    if (mode === "single") return day === selectedDay;
    if (mode === "range") return day === selectedDay || day === rangeEndDay;
    return multipleDays.includes(day);
  };

  const isDayInRange = (day: number) => {
    if (mode !== "range") return false;
    const lo = Math.min(selectedDay, rangeEndDay);
    const hi = Math.max(selectedDay, rangeEndDay);
    return day > lo && day < hi;
  };

  const showMonthDropdown = captionLayout === "dropdown" || captionLayout === "dropdown-months";
  const showYearDropdown = captionLayout === "dropdown" || captionLayout === "dropdown-years";

  return (
    <div
      data-slot="calendar"
      aria-disabled={disabled || undefined}
      className={cn(
        "w-fit rounded-md border bg-background p-3 space-y-2",
        disabled && "opacity-50",
        !devicePreview && "pointer-events-none",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant={buttonVariant}
          size="icon"
          disabled={!devicePreview || disabled}
          aria-label="Previous month"
          onClick={() => setMonthIdx((m) => (m === 0 ? 11 : m - 1))}
          className="size-6 p-0"
        >
          <ChevronLeft className="size-3.5" />
        </Button>
        <div className="flex items-center gap-1.5 text-xs font-medium">
          {showMonthDropdown ? (
            <span className="inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[11px]">
              {months[monthIdx]?.slice(0, 3)}
              <ChevronDown className="size-3 text-muted-foreground" />
            </span>
          ) : (
            <span>{months[monthIdx]}</span>
          )}
          {showYearDropdown ? (
            <span className="inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[11px]">
              {year}
              <ChevronDown className="size-3 text-muted-foreground" />
            </span>
          ) : (
            <span>{year}</span>
          )}
          {!devicePreview && badgeToken && (
            <span className="text-[9px] font-mono text-sky-400">{badgeToken}</span>
          )}
        </div>
        <Button
          type="button"
          variant={buttonVariant}
          size="icon"
          disabled={!devicePreview || disabled}
          aria-label="Next month"
          onClick={() => {
            if (monthIdx === 11) {
              setMonthIdx(0);
              setYear((y) => y + 1);
            } else {
              setMonthIdx((m) => m + 1);
            }
          }}
          className="size-6 p-0"
        >
          <ChevronRight className="size-3.5" />
        </Button>
      </div>
      <div className="space-y-1 text-center text-[10px]">
        <div className={cn("grid gap-1 text-muted-foreground", showWeekNumber ? "grid-cols-8" : "grid-cols-7")}>
          {showWeekNumber && <span className="w-6" />}
          {weekdays.map((d) => (
            <span key={d} className="w-6 font-normal">{d}</span>
          ))}
        </div>
        {weeks.map((week) => (
          <div
            key={week.wk}
            className={cn("grid gap-1 items-center", showWeekNumber ? "grid-cols-8" : "grid-cols-7")}
          >
            {showWeekNumber && (
              <span className="w-6 text-[10px] text-muted-foreground tabular-nums">
                {week.wk}
              </span>
            )}
            {week.days.map((entry, idx) => {
              if (entry.outside && !showOutsideDays) {
                return <span key={idx} className="w-6 h-6" />;
              }
              const active = !entry.outside && isDaySelected(entry.day);
              const inRange = !entry.outside && isDayInRange(entry.day);
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={!devicePreview || disabled || entry.outside}
                  onClick={() => !entry.outside && handleDayClick(entry.day)}
                  className={cn(
                    "w-6 h-6 rounded-md flex items-center justify-center transition-colors",
                    entry.outside && "text-muted-foreground opacity-50",
                    !entry.outside && active && "bg-primary text-primary-foreground font-medium",
                    !entry.outside && inRange && "bg-accent text-accent-foreground rounded-none",
                    !entry.outside && !active && !inRange && "text-foreground/80 hover:bg-muted",
                    devicePreview && !disabled && !entry.outside && "cursor-pointer",
                  )}
                >
                  {entry.day}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function PreviewDatePicker({
  variant,
  dateFormat,
  placeholder,
  mode,
  captionLayout,
  showWeekNumber,
  showOutsideDays,
  buttonVariant,
  disabled,
  badgeToken,
  devicePreview,
}: {
  variant: "button" | "input";
  dateFormat: "PPP" | "PP" | "P" | "yyyy-MM-dd";
  placeholder: string;
  mode: "single" | "range" | "multiple";
  captionLayout: "label" | "dropdown" | "dropdown-months" | "dropdown-years";
  showWeekNumber: boolean;
  showOutsideDays: boolean;
  buttonVariant: "ghost" | "outline" | "default" | "secondary";
  disabled: boolean;
  badgeToken?: string;
  devicePreview: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [hasPicked, setHasPicked] = useState(false);

  const formattedSample =
    dateFormat === "yyyy-MM-dd"
      ? "2026-12-09"
      : dateFormat === "P"
        ? "12/09/2026"
        : "December 9, 2026";

  const displayLabel = hasPicked
    ? mode === "range"
      ? `${formattedSample} – Dec 12, 2026`
      : formattedSample
    : placeholder || "Pick a date";

  const triggerEl =
    variant === "input" ? (
      <div
        data-slot="date-picker"
        className={cn(
          "relative flex items-center w-full",
          !devicePreview && "pointer-events-none",
        )}
      >
        <Input
          readOnly={!devicePreview}
          disabled={disabled}
          value={hasPicked ? displayLabel : ""}
          placeholder={placeholder || "Pick a date"}
          onChange={() => {}}
          className="h-8 text-xs pr-8"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={!devicePreview || disabled}
          onClick={() => devicePreview && setOpen((prev) => !prev)}
          className="absolute right-1 size-6 p-0"
          aria-label="Open calendar"
        >
          <CalendarIcon className="size-3.5 text-muted-foreground" />
        </Button>
      </div>
    ) : (
      <Button
        type="button"
        variant="outline"
        data-slot="date-picker"
        data-empty={!hasPicked || undefined}
        disabled={disabled}
        onClick={() => devicePreview && setOpen((prev) => !prev)}
        className={cn(
          "w-full h-8 justify-start text-left font-normal text-xs",
          !hasPicked && "text-muted-foreground",
          !devicePreview && "pointer-events-none",
        )}
      >
        <CalendarIcon className="mr-2 size-3.5 shrink-0" />
        <span className="truncate">{displayLabel}</span>
        {!devicePreview && badgeToken && (
          <span className="ml-auto text-[9px] font-mono text-sky-400">{badgeToken}</span>
        )}
      </Button>
    );

  if (!devicePreview) {
    return (
      <div className="relative w-full">
        <div
          className={cn("w-full", !disabled && "cursor-pointer")}
          onClick={() => {
            if (!disabled) {
              setOpen((prev) => !prev);
            }
          }}
        >
          {triggerEl}
        </div>
        {open && (
          <div
            data-slot="date-picker-content"
            className="absolute left-0 top-full z-50 mt-1 rounded-md border bg-popover text-popover-foreground shadow-md p-0"
            onClick={(e) => {
              e.stopPropagation();
              setHasPicked(true);
            }}
          >
            <PreviewCalendar
              mode={mode}
              captionLayout={captionLayout}
              showWeekNumber={showWeekNumber}
              showOutsideDays={showOutsideDays}
              buttonVariant={buttonVariant}
              disabled={disabled}
              badgeToken={badgeToken}
              devicePreview={devicePreview}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{triggerEl}</PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <div onClick={() => setHasPicked(true)}>
          <PreviewCalendar
            mode={mode}
            captionLayout={captionLayout}
            showWeekNumber={showWeekNumber}
            showOutsideDays={showOutsideDays}
            buttonVariant={buttonVariant}
            disabled={disabled}
            badgeToken={badgeToken}
            devicePreview={devicePreview}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}

interface StudioQuestionnaireContextValue {
  activeStep: number;
  totalSteps: number;
  stepNames: string[];
  answers: Record<string, string[]>;
  freeform: Record<string, string>;
  error: string | null;
  submitted: boolean;
  devicePreview: boolean;
  selectChoice: (itemName: string, value: string, multiple: boolean) => void;
  setFreeformValue: (itemName: string, text: string) => void;
  goPrev: () => void;
  goSkip: () => void;
  goNext: () => void;
  submit: () => void;
}

const StudioQuestionnaireContext = React.createContext<StudioQuestionnaireContextValue | null>(
  null,
);

interface StudioQuestionnaireItemContextValue {
  name: string;
  required: boolean;
  multiple: boolean;
  stepIndex: number;
}

const StudioQuestionnaireItemContext =
  React.createContext<StudioQuestionnaireItemContextValue | null>(null);

function PreviewQuestionnaire({
  stepItems,
  shortcuts,
  disabled,
  children,
  devicePreview,
}: {
  stepItems: Array<{ name: string; required: boolean }>;
  shortcuts: boolean;
  disabled: boolean;
  children: React.ReactNode;
  devicePreview: boolean;
}) {
  const [activeStep, setActiveStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [freeform, setFreeform] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const totalSteps = Math.max(1, stepItems.length);
  const currentItem = stepItems[activeStep];

  const hasAnswer = (name: string) => {
    const selected = answers[name] || [];
    const text = (freeform[name] || "").trim();
    return selected.length > 0 || text.length > 0;
  };

  const selectChoice = (itemName: string, value: string, multiple: boolean) => {
    if (!devicePreview || disabled) return;
    setError(null);
    setAnswers((prev) => {
      const current = prev[itemName] || [];
      if (multiple) {
        const exists = current.includes(value);
        return {
          ...prev,
          [itemName]: exists ? current.filter((v) => v !== value) : [...current, value],
        };
      }
      return { ...prev, [itemName]: [value] };
    });
  };

  const setFreeformValue = (itemName: string, text: string) => {
    if (!devicePreview || disabled) return;
    setError(null);
    setFreeform((prev) => ({ ...prev, [itemName]: text }));
  };

  const goPrev = () => {
    if (!devicePreview || disabled) return;
    setError(null);
    setActiveStep((s) => Math.max(0, s - 1));
  };

  const goSkip = () => {
    if (!devicePreview || disabled) return;
    setError(null);
    setActiveStep((s) => Math.min(totalSteps - 1, s + 1));
  };

  const goNext = () => {
    if (!devicePreview || disabled) return;
    if (currentItem?.required && !hasAnswer(currentItem.name)) {
      setError("Please select an option.");
      return;
    }
    setError(null);
    setActiveStep((s) => Math.min(totalSteps - 1, s + 1));
  };

  const submit = () => {
    if (!devicePreview || disabled) return;
    if (currentItem?.required && !hasAnswer(currentItem.name)) {
      setError("Please select an option.");
      return;
    }
    setError(null);
    setSubmitted(true);
  };

  return (
    <StudioQuestionnaireContext.Provider
      value={{
        activeStep,
        totalSteps,
        stepNames: stepItems.map((s) => s.name),
        answers,
        freeform,
        error,
        submitted,
        devicePreview,
        selectChoice,
        setFreeformValue,
        goPrev,
        goSkip,
        goNext,
        submit,
      }}
    >
      <div
        data-slot="questionnaire"
        data-shortcuts={shortcuts ? "true" : undefined}
        aria-disabled={disabled || undefined}
        className={cn(
          "w-full rounded-lg border bg-card p-4 space-y-4",
          disabled && "opacity-50",
        )}
      >
        {children}
      </div>
    </StudioQuestionnaireContext.Provider>
  );
}

/**
 * Renders form and input Studio bricks. In device preview mode, disables
 * editor-only `pointer-events-none` / `readOnly` restrictions so every control
 * functions interactively like a real app.
 */
export function renderFormBrick(ctx: StudioBrickRenderContext): React.ReactNode | undefined {
  const {
    binding,
    studioNode,
    source,
    labelText,
    devicePreview,
    previewRuntime,
    buttonJustifyClass,
    slots,
    defaultOptions,
    renderSlotOrFallback,
    onNavigateRoute,
  } = ctx;

  switch (binding.componentType) {
    case "button": {
      const iconName = resolvePreviewBinding(source, "icon", "", previewRuntime).text.trim();
      const iconPos = resolvePreviewBinding(source, "iconPosition", "left", previewRuntime).text;
      if (ctx.overlayKind === "dropdown-menu") {
        const isDestructive = binding.variant === "destructive";
        const isDisabled = Boolean(binding.propMappings?.disabled);
        return (
          <div
            data-slot="dropdown-menu-item"
            data-variant={isDestructive ? "destructive" : "default"}
            data-disabled={isDisabled ? "" : undefined}
            className={cn(
              "min-h-7 gap-2 rounded-md px-2 py-1 text-xs/relaxed relative flex w-full items-center select-none",
              isDestructive
                ? "text-destructive hover:bg-destructive/10 dark:hover:bg-destructive/20"
                : "text-foreground hover:bg-accent hover:text-accent-foreground",
              isDisabled && "opacity-50 pointer-events-none",
              !devicePreview && "pointer-events-none",
            )}
          >
            {iconName && iconPos !== "right" && <StudioLucideIcon name={iconName} className="size-3.5 shrink-0" />}
            <span className="truncate">{labelText}</span>
            {iconName && iconPos === "right" && <StudioLucideIcon name={iconName} className="size-3.5 shrink-0 ml-auto" />}
          </div>
        );
      }
      const sizeVal = resolvePreviewBinding(source, "buttonSize", binding.propMappings?.buttonSize || "default", previewRuntime).text;
      const isLoading = resolvePreviewBool(source, "loading", false, previewRuntime);
      const isDisabled = resolvePreviewBool(source, "disabled", Boolean(binding.propMappings?.disabled), previewRuntime);
      const isIconOnly = sizeVal === "icon" && Boolean(iconName);
      const linkTo = studioNode?.linkTo;
      const variantPrev = resolvePreviewBinding(source, "variant", binding.variant || "default", previewRuntime);
      const btnVariant =
        (!variantPrev.isBound ? variantPrev.text : binding.variant) as
          | "default"
          | "secondary"
          | "outline"
          | "destructive"
          | "ghost"
          | "link" || "default";
      const btnSize = (sizeVal as "default" | "sm" | "lg" | "icon") || "default";
      const extraBtnClass =
        binding.propMappings?.extraProps?.className?.mode === "inline"
          ? binding.propMappings.extraProps.className.value
          : "";
      const resolvedBox = ctx.effectiveBoxLayout ?? studioNode?.layout;
      const btnWidthClass =
        !resolvedBox || resolvedBox.widthMode !== "hug" ? "w-full" : "";
      const btnHeightClass =
        !resolvedBox || resolvedBox.heightMode !== "hug"
          ? "h-full"
          : binding.style?.padding
            ? "h-auto"
            : "";
      const btnClassName = cn(
        btnWidthClass,
        btnHeightClass,
        "gap-1.5",
        !devicePreview && "pointer-events-none",
        isDisabled && "opacity-50",
        buttonJustifyClass,
        extraBtnClass,
      );
      const btnContent = (
        <>
          {isLoading && <span className="size-3 rounded-full border-2 border-current border-t-transparent animate-spin" />}
          {!isLoading && iconName && iconPos !== "right" && <StudioLucideIcon name={iconName} className="size-4 shrink-0" />}
          {!isIconOnly && labelText}
          {!isLoading && iconName && iconPos === "right" && !isIconOnly && <StudioLucideIcon name={iconName} className="size-4 shrink-0" />}
        </>
      );

      if (devicePreview && ctx.overlayInPortal && ctx.overlayKind === "alert-dialog") {
        const isCancel =
          binding.id.endsWith("-cancel") || labelText.trim().toLowerCase() === "cancel";
        const AlertBtn = isCancel ? AlertDialogCancel : AlertDialogAction;
        return (
          <AlertBtn
            variant={btnVariant === "secondary" || btnVariant === "ghost" || btnVariant === "link" ? "outline" : btnVariant}
            size={btnSize === "lg" ? "default" : btnSize}
            style={ctx.buttonInlineStyle}
            onClick={linkTo && onNavigateRoute ? () => onNavigateRoute(linkTo) : undefined}
            className={btnClassName}
          >
            {btnContent}
          </AlertBtn>
        );
      }

      const handlePreviewButtonClick = () => {
        if (!devicePreview || isDisabled || isLoading) return;
        const hasBoundClick = Boolean(
          studioNode &&
            (studioNode.eventBindings?.click ||
              ((studioNode.actionId || studioNode.actionName) &&
                (studioNode.triggerEvent || "click") === "click")),
        );
        if (previewRuntime && studioNode) {
          previewRuntime.triggerNodeEvent(studioNode, "click");
        }
        if (linkTo && onNavigateRoute && !hasBoundClick) {
          onNavigateRoute(linkTo);
        }
      };

      const buttonNode = (
        <Button
          type="button"
          variant={btnVariant}
          size={btnSize}
          disabled={devicePreview ? isDisabled : undefined}
          style={ctx.buttonInlineStyle}
          aria-label={isIconOnly ? labelText : undefined}
          onClick={devicePreview ? handlePreviewButtonClick : undefined}
          className={btnClassName}
        >
          {btnContent}
        </Button>
      );

      if (
        devicePreview &&
        ctx.overlayInPortal &&
        ctx.overlayKind === "dialog" &&
        (binding.id.endsWith("-cancel") || labelText.trim().toLowerCase() === "cancel")
      ) {
        return <DialogClose asChild>{buttonNode}</DialogClose>;
      }

      return buttonNode;
    }
    case "button-group": {
      const orient = resolvePreviewBinding(source, "orientation", "horizontal").text as "horizontal" | "vertical";
      return (
        <ButtonGroup orientation={orient} className={cn(!devicePreview && "pointer-events-none")}>
          {defaultOptions.map((opt) => (
            <Button
              key={opt.id}
              type="button"
              variant={(binding.variant as "default" | "outline") || "outline"}
              size="sm"
              onClick={
                devicePreview && opt.href && onNavigateRoute
                  ? () => onNavigateRoute(opt.href!)
                  : undefined
              }
            >
              {opt.label}
            </Button>
          ))}
        </ButtonGroup>
      );
    }
    case "input": {
      const hasLabel = resolvePreviewBool(source, "hasLabel", binding.propMappings?.hasLabel ?? false, previewRuntime);
      const placeholder = resolvePreviewBinding(source, "placeholder", `Enter ${labelText}...`, previewRuntime).text;
      const inputType = resolvePreviewBinding(source, "inputType", "text", previewRuntime).text;
      const isDisabled = resolvePreviewBool(source, "disabled", Boolean(binding.propMappings?.disabled), previewRuntime);
      const isReadOnly = resolvePreviewBool(source, "readOnly", Boolean(binding.propMappings?.readOnly), previewRuntime);
      const valPrev = resolvePreviewBinding(source, "value", "", previewRuntime);
      const runtimeProps = getTextControlRuntimeProps({
        source,
        studioNode,
        devicePreview,
        runtime: previewRuntime,
      });
      return (
        <div className="w-full h-full flex flex-col justify-center gap-1">
          {hasLabel && (
            <div className="flex items-center justify-between gap-1">
              <InlineBrickText
                ctx={ctx}
                propKey="label"
                target="label"
                value={labelText}
                className="text-[11px] font-medium text-foreground/80 truncate"
              />
              {!devicePreview && valPrev.badgeToken && (
                <span className="text-[9px] font-mono text-sky-400 truncate">{valPrev.badgeToken}</span>
              )}
            </div>
          )}
          <Input
            readOnly={!devicePreview || isReadOnly}
            disabled={isDisabled}
            type={inputType}
            placeholder={placeholder}
            {...runtimeProps}
            className={cn("w-full", !devicePreview && "pointer-events-none")}
          />
        </div>
      );
    }
    case "input-group": {
      if (slots?.content?.children.length) {
        const isDisabled = resolvePreviewBool(
          source,
          "disabled",
          Boolean(binding.propMappings?.disabled),
          previewRuntime,
        );
        return (
          <InputGroup
            data-disabled={isDisabled ? "true" : undefined}
            className="h-auto min-h-7"
          >
            {renderSlotOrFallback("content", null)}
          </InputGroup>
        );
      }
      const prefix = resolvePreviewBinding(source, "prefixText", "https://", previewRuntime).text;
      const suffix = resolvePreviewBinding(source, "suffixText", "", previewRuntime).text;
      const placeholder = resolvePreviewBinding(source, "placeholder", "example.com", previewRuntime).text;
      const iconName = resolvePreviewBinding(source, "icon", "", previewRuntime).text.trim();
      const valPrev = resolvePreviewBinding(source, "value", "", previewRuntime);
      const runtimeProps = getTextControlRuntimeProps({
        source,
        studioNode,
        devicePreview,
        runtime: previewRuntime,
      });
      return (
        <div className="w-full h-full flex flex-col justify-center gap-1">
          <div className="flex items-center justify-between gap-1">
            <InlineBrickText
              ctx={ctx}
              propKey="label"
              target="label"
              value={labelText}
              className="text-[11px] font-medium text-foreground/80 truncate"
            />
            {!devicePreview && valPrev.badgeToken && (
              <span className="text-[9px] font-mono text-sky-400 truncate">{valPrev.badgeToken}</span>
            )}
          </div>
          <InputGroup className={cn("h-8", !devicePreview && "pointer-events-none")}>
            {(iconName || prefix) && (
              <InputGroupAddon align="inline-start">
                <InputGroupText className="gap-1">
                  {iconName && <StudioLucideIcon name={iconName} className="size-3.5 shrink-0" />}
                  {prefix}
                </InputGroupText>
              </InputGroupAddon>
            )}
            <InputGroupInput
              readOnly={!devicePreview}
              placeholder={placeholder}
              {...runtimeProps}
              className="text-xs"
            />
            {suffix && (
              <InputGroupAddon align="inline-end">
                <InputGroupText>{suffix}</InputGroupText>
              </InputGroupAddon>
            )}
          </InputGroup>
        </div>
      );
    }
    case "input-group-input": {
      const placeholder = resolvePreviewBinding(
        source,
        "placeholder",
        labelText || "Search...",
        previewRuntime,
      ).text;
      const valPrev = resolvePreviewBinding(source, "value", "", previewRuntime);
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        Boolean(binding.propMappings?.disabled),
        previewRuntime,
      );
      const isReadOnly = resolvePreviewBool(
        source,
        "readOnly",
        Boolean(binding.propMappings?.readOnly),
        previewRuntime,
      );
      const isInvalid = resolvePreviewBool(
        source,
        "invalid",
        Boolean(binding.propMappings?.invalid),
        previewRuntime,
      );
      const runtimeProps = getTextControlRuntimeProps({
        source,
        studioNode,
        devicePreview,
        runtime: previewRuntime,
      });
      return (
        <InputGroupInput
          placeholder={placeholder}
          disabled={isDisabled}
          readOnly={!devicePreview || isReadOnly}
          aria-invalid={isInvalid || undefined}
          {...runtimeProps}
          className={cn("text-xs", !devicePreview && "pointer-events-none")}
        />
      );
    }
    case "input-group-textarea": {
      const placeholder = resolvePreviewBinding(
        source,
        "placeholder",
        labelText || "Enter message...",
        previewRuntime,
      ).text;
      const valPrev = resolvePreviewBinding(source, "value", "", previewRuntime);
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        Boolean(binding.propMappings?.disabled),
        previewRuntime,
      );
      const isReadOnly = resolvePreviewBool(
        source,
        "readOnly",
        Boolean(binding.propMappings?.readOnly),
        previewRuntime,
      );
      const isInvalid = resolvePreviewBool(
        source,
        "invalid",
        Boolean(binding.propMappings?.invalid),
        previewRuntime,
      );
      const runtimeProps = getTextControlRuntimeProps({
        source,
        studioNode,
        devicePreview,
        runtime: previewRuntime,
      });
      return (
        <InputGroupTextarea
          placeholder={placeholder}
          disabled={isDisabled}
          readOnly={!devicePreview || isReadOnly}
          aria-invalid={isInvalid || undefined}
          {...runtimeProps}
          className={cn("text-xs", !devicePreview && "pointer-events-none")}
        />
      );
    }
    case "input-group-addon": {
      const alignRaw = resolvePreviewBinding(
        source,
        "addonAlign",
        binding.propMappings?.addonAlign || "inline-start",
      ).text;
      const align: "inline-start" | "inline-end" | "block-start" | "block-end" =
        alignRaw === "inline-end" || alignRaw === "block-start" || alignRaw === "block-end"
          ? alignRaw
          : "inline-start";
      return (
        <InputGroupAddon align={align}>
          {slots?.content ? (
            renderSlotOrFallback("content", null)
          ) : (
            <span className="text-[10px] text-muted-foreground">Drop Addon</span>
          )}
        </InputGroupAddon>
      );
    }
    case "input-group-button": {
      const iconName = resolvePreviewBinding(
        source,
        "icon",
        binding.propMappings?.icon || "",
      ).text.trim();
      const sizeRaw = binding.propMappings?.inputGroupButtonSize;
      const size: "xs" | "icon-xs" | "sm" | "icon-sm" =
        sizeRaw === "icon-xs" || sizeRaw === "sm" || sizeRaw === "icon-sm" ? sizeRaw : "xs";
      const variantRaw = binding.variant;
      const variant: "default" | "destructive" | "outline" | "secondary" | "ghost" | "link" =
        variantRaw === "default" ||
        variantRaw === "destructive" ||
        variantRaw === "outline" ||
        variantRaw === "secondary" ||
        variantRaw === "link"
          ? variantRaw
          : "ghost";
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        Boolean(binding.propMappings?.disabled),
      );
      return (
        <InputGroupButton
          size={size}
          variant={variant}
          disabled={isDisabled}
          className={cn(!devicePreview && "pointer-events-none")}
        >
          {iconName && <StudioLucideIcon name={iconName} className="size-3.5 shrink-0" />}
          {size !== "icon-xs" && size !== "icon-sm" && (
            <span className="truncate">{labelText || "Action"}</span>
          )}
        </InputGroupButton>
      );
    }
    case "input-group-text": {
      const iconName = resolvePreviewBinding(
        source,
        "icon",
        binding.propMappings?.icon || "",
      ).text.trim();
      const text = resolvePreviewBinding(source, "label", binding.label ?? "").text;
      return (
        <InputGroupText className="gap-1">
          {iconName && <StudioLucideIcon name={iconName} className="size-3.5 shrink-0" />}
          {text && <span className="truncate">{text}</span>}
        </InputGroupText>
      );
    }
    case "input-otp": {
      const len = Math.max(
        1,
        Math.min(
          12,
          resolvePreviewNum(
            source,
            "maxLength",
            typeof binding.propMappings?.maxLength === "number"
              ? binding.propMappings.maxLength
              : 6,
          ),
        ),
      );
      if (slots?.content?.children.length) {
        const patternRaw = resolvePreviewBinding(
          source,
          "otpPattern",
          binding.propMappings?.otpPattern || "default",
        ).text;
        const otpPattern: "default" | "digits" | "digits_and_chars" =
          patternRaw === "digits" || patternRaw === "digits_and_chars"
            ? patternRaw
            : "default";
        const isDisabled = resolvePreviewBool(
          source,
          "disabled",
          Boolean(binding.propMappings?.disabled),
        );
        return (
          <InteractiveComposableOtp
            maxLength={len}
            otpPattern={otpPattern}
            disabled={isDisabled}
            devicePreview={devicePreview}
          >
            {renderSlotOrFallback("content", null)}
          </InteractiveComposableOtp>
        );
      }
      const valPrev = resolvePreviewBinding(source, "value", "");
      return (
        <PreviewOtpInput
          length={len}
          devicePreview={devicePreview}
          labelText={labelText}
          badgeToken={valPrev.badgeToken}
        />
      );
    }
    case "input-otp-group": {
      const inner = slots?.content ? (
        renderSlotOrFallback("content", null)
      ) : (
        <span className="px-2 py-1 text-[10px] text-muted-foreground">Drop OTP Slots</span>
      );
      return (
        <div
          data-slot="input-otp-group"
          className="has-aria-invalid:ring-destructive/20 dark:has-aria-invalid:ring-destructive/40 has-aria-invalid:border-destructive rounded-md has-aria-invalid:ring-[2px] flex items-center"
        >
          {inner}
        </div>
      );
    }
    case "input-otp-slot": {
      const slotIndex = Math.max(
        0,
        resolvePreviewNum(
          source,
          "slotIndex",
          typeof binding.propMappings?.slotIndex === "number"
            ? binding.propMappings.slotIndex
            : 0,
        ),
      );
      const isInvalid = resolvePreviewBool(
        source,
        "invalid",
        Boolean(binding.propMappings?.invalid),
      );
      const otpCtx = ctx.otpContext;
      const char = otpCtx?.value[slotIndex] ?? "";
      const isActive = Boolean(otpCtx && otpCtx.activeIndex === slotIndex);
      return (
        <div
          data-slot="input-otp-slot"
          data-active={isActive ? "true" : "false"}
          aria-invalid={isInvalid || undefined}
          className="bg-input/20 dark:bg-input/30 border-input data-[active=true]:border-ring data-[active=true]:ring-ring/30 data-[active=true]:aria-invalid:ring-destructive/20 dark:data-[active=true]:aria-invalid:ring-destructive/40 aria-invalid:border-destructive data-[active=true]:aria-invalid:border-destructive size-7 border-y border-r text-xs/relaxed transition-all outline-none first:rounded-l-md first:border-l last:rounded-r-md data-[active=true]:ring-[2px] relative flex items-center justify-center data-[active=true]:z-10"
        >
          {char}
        </div>
      );
    }
    case "input-otp-separator": {
      return (
        <div
          data-slot="input-otp-separator"
          role="separator"
          className="flex items-center text-muted-foreground"
        >
          <Minus className="size-4" />
        </div>
      );
    }
    case "textarea": {
      const placeholder = resolvePreviewBinding(source, "placeholder", labelText, previewRuntime).text;
      const valPrev = resolvePreviewBinding(source, "value", "", previewRuntime);
      const runtimeProps = getTextControlRuntimeProps({
        source,
        studioNode,
        devicePreview,
        runtime: previewRuntime,
      });
      return (
        <div className="w-full h-full flex flex-col gap-1">
          {!devicePreview && valPrev.badgeToken && (
            <span className="text-[9px] font-mono text-sky-400 self-end">{valPrev.badgeToken}</span>
          )}
          <Textarea
            readOnly={!devicePreview}
            placeholder={placeholder}
            {...runtimeProps}
            className={cn(
              "w-full flex-1 min-h-[60px] text-xs resize-none",
              !devicePreview && "pointer-events-none",
            )}
          />
        </div>
      );
    }
    case "select": {
      const hasComposableSelect =
        Boolean(slots?.trigger?.children.length) ||
        Boolean(slots?.content?.children.length);
      const placeholder = resolvePreviewBinding(source, "placeholder", labelText).text;
      const valPrev = resolvePreviewBinding(source, "value", "");
      if (hasComposableSelect) {
        const defaultVal =
          valPrev.text ||
          (typeof binding.propMappings?.defaultValue === "string"
            ? binding.propMappings.defaultValue
            : "");
        return (
          <InteractiveComposableSelect
            defaultValue={defaultVal}
            devicePreview={devicePreview}
          >
            {slots?.trigger ? renderSlotOrFallback("trigger", null) : null}
            {slots?.content ? renderSlotOrFallback("content", null) : null}
          </InteractiveComposableSelect>
        );
      }
      return (
        <div className="w-full h-full flex flex-col justify-center gap-1">
          <div className="flex items-center justify-between gap-1">
            <InlineBrickText
              ctx={ctx}
              propKey="label"
              target="label"
              value={labelText}
              className="text-[11px] font-medium text-foreground/80 truncate"
            />
            {!devicePreview && valPrev.badgeToken && (
              <span className="text-[9px] font-mono text-sky-400 truncate">{valPrev.badgeToken}</span>
            )}
          </div>
          <Select>
            <SelectTrigger className={cn("h-8 text-xs", !devicePreview && "pointer-events-none")}>
              <SelectValue placeholder={placeholder} />
            </SelectTrigger>
            <SelectContent>
              {defaultOptions.map((opt) => (
                <SelectItem key={opt.id} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      );
    }
    case "select-trigger": {
      const size = binding.propMappings?.selectSize === "sm" ? "sm" : "default";
      const isInvalid = resolvePreviewBool(
        source,
        "invalid",
        Boolean(binding.propMappings?.invalid),
      );
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        Boolean(binding.propMappings?.disabled),
      );
      const triggerCtx = ctx.selectContext
        ? { ...ctx.selectContext, inSelectTrigger: true }
        : {
            inSelect: true,
            inSelectTrigger: true,
            open: false,
            value: "",
            onToggleOpen: () => {},
            onSelectValue: () => {},
          };
      const inner = slots?.content ? (
        renderSlotOrFallback("content", null)
      ) : (
        <SelectValue placeholder={labelText || "Select an option"} />
      );
      if (devicePreview && ctx.selectContext?.inSelect) {
        return (
          <SelectTrigger
            size={size}
            disabled={isDisabled}
            aria-invalid={isInvalid || undefined}
            className="w-full text-xs"
          >
            <StudioSelectContext.Provider value={triggerCtx}>
              {inner}
            </StudioSelectContext.Provider>
          </SelectTrigger>
        );
      }
      const triggerBtn = (
        <div
          className="w-full"
          onClick={
            !devicePreview && ctx.selectContext?.inSelect
              ? () => ctx.selectContext?.onToggleOpen()
              : undefined
          }
        >
          <SelectTrigger
            size={size}
            disabled={isDisabled}
            aria-invalid={isInvalid || undefined}
            className={cn("w-full text-xs", !devicePreview && "pointer-events-none")}
          >
            <StudioSelectContext.Provider value={triggerCtx}>
              {inner}
            </StudioSelectContext.Provider>
          </SelectTrigger>
        </div>
      );
      if (ctx.selectContext?.inSelect) {
        return triggerBtn;
      }
      return <Select>{triggerBtn}</Select>;
    }
    case "select-value": {
      const placeholder = resolvePreviewBinding(
        source,
        "placeholder",
        labelText || "Select an option",
      ).text;
      if (devicePreview && ctx.selectContext?.inSelect) {
        return <SelectValue placeholder={placeholder} />;
      }
      const selectedVal = ctx.selectContext?.value;
      return (
        <span
          data-slot="select-value"
          className={cn(
            "text-xs truncate",
            !selectedVal && "text-muted-foreground",
          )}
        >
          {selectedVal || placeholder}
        </span>
      );
    }
    case "select-content": {
      const alignItemWithTrigger = resolvePreviewBool(
        source,
        "alignItemWithTrigger",
        binding.propMappings?.alignItemWithTrigger !== false,
      );
      const contentCtx = ctx.selectContext
        ? { ...ctx.selectContext, inSelectContent: true }
        : {
            inSelect: true,
            inSelectContent: true,
            open: true,
            value: "",
            onToggleOpen: () => {},
            onSelectValue: () => {},
          };
      const inner = slots?.content ? (
        renderSlotOrFallback("content", null)
      ) : (
        <div className="px-2 py-1.5 text-[10px] text-muted-foreground">
          Drop Select Group or Select Item
        </div>
      );
      if (devicePreview && ctx.selectContext?.inSelect) {
        return (
          <SelectContent position={alignItemWithTrigger ? "item-aligned" : "popper"}>
            <StudioSelectContext.Provider value={contentCtx}>
              {inner}
            </StudioSelectContext.Provider>
          </SelectContent>
        );
      }
      if (ctx.selectContext?.inSelect && !ctx.selectContext.open) {
        return <></>;
      }
      return (
        <div
          data-slot="select-content"
          className="bg-popover text-popover-foreground ring-foreground/10 w-full min-w-32 rounded-lg p-1 shadow-md ring-1"
        >
          <StudioSelectContext.Provider value={contentCtx}>
            {inner}
          </StudioSelectContext.Provider>
        </div>
      );
    }
    case "select-group": {
      const groupCtx = ctx.selectContext
        ? { ...ctx.selectContext, inSelectGroup: true }
        : {
            inSelect: true,
            inSelectContent: true,
            inSelectGroup: true,
            open: true,
            value: "",
            onToggleOpen: () => {},
            onSelectValue: () => {},
          };
      const inner = slots?.content ? (
        renderSlotOrFallback("content", null)
      ) : (
        <div className="px-2 py-1 text-[10px] text-muted-foreground">
          Drop Select Label or Select Item
        </div>
      );
      if (devicePreview && ctx.selectContext?.inSelectContent) {
        return (
          <SelectGroup>
            <StudioSelectContext.Provider value={groupCtx}>
              {inner}
            </StudioSelectContext.Provider>
          </SelectGroup>
        );
      }
      return (
        <div data-slot="select-group" className="scroll-my-1 p-1 flex flex-col gap-0.5">
          <StudioSelectContext.Provider value={groupCtx}>
            {inner}
          </StudioSelectContext.Provider>
        </div>
      );
    }
    case "select-label": {
      const text = resolvePreviewBinding(source, "label", labelText || "Options").text;
      if (devicePreview && ctx.selectContext?.inSelectGroup) {
        return <SelectLabel>{text}</SelectLabel>;
      }
      return (
        <div
          data-slot="select-label"
          className="text-muted-foreground px-2 py-1.5 text-xs"
        >
          {text}
        </div>
      );
    }
    case "select-item": {
      const itemVal =
        resolvePreviewBinding(source, "value", binding.propMappings?.value || binding.id).text ||
        binding.id;
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        Boolean(binding.propMappings?.disabled),
      );
      const itemLabel = resolvePreviewBinding(
        source,
        "label",
        labelText || itemVal,
      ).text;
      if (devicePreview && ctx.selectContext?.inSelectContent) {
        return (
          <SelectItem value={itemVal} disabled={isDisabled}>
            {itemLabel}
          </SelectItem>
        );
      }
      const isSelectedItem = ctx.selectContext?.value === itemVal;
      return (
        <div
          data-slot="select-item"
          data-disabled={isDisabled ? "true" : undefined}
          onClick={
            !devicePreview && !isDisabled && ctx.selectContext?.inSelect
              ? () => ctx.selectContext?.onSelectValue(itemVal)
              : undefined
          }
          className={cn(
            "relative flex w-full items-center justify-between rounded-md py-1.5 pr-6 pl-2 text-xs select-none hover:bg-accent hover:text-accent-foreground",
            isDisabled && "pointer-events-none opacity-50",
          )}
        >
          <span className="truncate">{itemLabel}</span>
          {isSelectedItem && <Check className="size-3.5 absolute right-2" />}
        </div>
      );
    }
    case "select-separator": {
      if (devicePreview && ctx.selectContext?.inSelectContent) {
        return <SelectSeparator />;
      }
      return <div data-slot="select-separator" className="bg-border/50 -mx-1 my-1 h-px" />;
    }
    case "combobox": {
      const hasComposableCombobox =
        Boolean(slots?.input?.children.length) ||
        Boolean(slots?.content?.children.length);
      if (hasComposableCombobox) {
        const defaultVal = resolvePreviewBinding(source, "value", "").text;
        const isMultiple = resolvePreviewBool(
          source,
          "multiple",
          Boolean(binding.propMappings?.multiple),
        );
        return (
          <InteractiveComposableCombobox
            defaultValue={defaultVal}
            multiple={isMultiple}
          >
            {slots?.input ? renderSlotOrFallback("input", null) : null}
            {slots?.content ? renderSlotOrFallback("content", null) : null}
          </InteractiveComposableCombobox>
        );
      }
      const placeholder = resolvePreviewBinding(source, "placeholder", "Search...").text;
      const valPrev = resolvePreviewBinding(source, "value", "");
      return (
        <PreviewCombobox
          labelText={labelText}
          placeholder={placeholder}
          badgeToken={valPrev.badgeToken}
          options={defaultOptions}
          devicePreview={devicePreview}
        />
      );
    }
    case "combobox-input": {
      const placeholder = resolvePreviewBinding(
        source,
        "placeholder",
        labelText || "Select a framework",
      ).text;
      const showClear = resolvePreviewBool(
        source,
        "showClear",
        Boolean(binding.propMappings?.showClear),
      );
      const isInvalid = resolvePreviewBool(
        source,
        "invalid",
        Boolean(binding.propMappings?.invalid),
      );
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        Boolean(binding.propMappings?.disabled),
      );
      const cbCtx = ctx.comboboxContext;
      const displayVal = cbCtx?.multiple
        ? cbCtx.selectedValues.join(", ")
        : cbCtx?.query ?? "";
      return (
        <div
          data-slot="combobox-input"
          aria-invalid={isInvalid || undefined}
          onClick={
            !isDisabled && cbCtx?.inCombobox
              ? () => cbCtx.onToggleOpen()
              : undefined
          }
          className={cn(
            "border-input bg-input/20 dark:bg-input/30 flex h-8 w-full items-center justify-between gap-1.5 rounded-md border px-2 text-xs transition-colors",
            isInvalid && "border-destructive ring-2 ring-destructive/20",
            isDisabled && "opacity-50 pointer-events-none",
          )}
        >
          <input
            type="text"
            value={displayVal}
            placeholder={placeholder}
            disabled={isDisabled}
            readOnly={!devicePreview}
            onChange={
              devicePreview && cbCtx
                ? (e) => {
                    cbCtx.onSetQuery(e.target.value);
                    cbCtx.onSetOpen(true);
                  }
                : undefined
            }
            onClick={
              devicePreview
                ? (e) => {
                    e.stopPropagation();
                    cbCtx?.onSetOpen(true);
                  }
                : undefined
            }
            className={cn(
              "w-full min-w-0 bg-transparent outline-none placeholder:text-muted-foreground text-xs",
              !devicePreview && "pointer-events-none",
            )}
          />
          {showClear && displayVal && devicePreview && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                cbCtx?.onClearValue();
              }}
              className="text-muted-foreground hover:text-foreground text-[10px] px-1"
              aria-label="Clear"
            >
              ×
            </button>
          )}
          <ChevronsUpDown className="size-3.5 text-muted-foreground shrink-0 pointer-events-none" />
        </div>
      );
    }
    case "combobox-content": {
      if (ctx.comboboxContext?.inCombobox && !ctx.comboboxContext.open) {
        return <></>;
      }
      const contentCtx = ctx.comboboxContext
        ? { ...ctx.comboboxContext, inComboboxContent: true }
        : {
            inCombobox: true,
            inComboboxContent: true,
            open: true,
            value: "",
            query: "",
            multiple: false,
            selectedValues: [],
            onToggleOpen: () => {},
            onSetOpen: () => {},
            onSetQuery: () => {},
            onSelectValue: () => {},
            onClearValue: () => {},
          };
      const inner = slots?.content ? (
        renderSlotOrFallback("content", null)
      ) : (
        <div className="px-2 py-1.5 text-[10px] text-muted-foreground">
          Drop Combobox Empty or Combobox List
        </div>
      );
      return (
        <div
          data-slot="combobox-content"
          className="bg-popover text-popover-foreground ring-foreground/10 w-full min-w-36 rounded-lg p-1 shadow-md ring-1"
        >
          <StudioComboboxContext.Provider value={contentCtx}>
            {inner}
          </StudioComboboxContext.Provider>
        </div>
      );
    }
    case "combobox-empty": {
      const emptyText = resolvePreviewBinding(
        source,
        "label",
        labelText || "No items found.",
      ).text;
      if (devicePreview && ctx.comboboxContext?.inComboboxContent) {
        return null;
      }
      return (
        <div
          data-slot="combobox-empty"
          className="py-2 px-2 text-center text-xs text-muted-foreground"
        >
          {emptyText}
        </div>
      );
    }
    case "combobox-list": {
      const listCtx = ctx.comboboxContext
        ? { ...ctx.comboboxContext, inComboboxList: true }
        : {
            inCombobox: true,
            inComboboxContent: true,
            inComboboxList: true,
            open: true,
            value: "",
            query: "",
            multiple: false,
            selectedValues: [],
            onToggleOpen: () => {},
            onSetOpen: () => {},
            onSetQuery: () => {},
            onSelectValue: () => {},
            onClearValue: () => {},
          };
      const inner = slots?.content ? (
        renderSlotOrFallback("content", null)
      ) : (
        <div className="px-2 py-1 text-[10px] text-muted-foreground">
          Drop Combobox Group or Combobox Item
        </div>
      );
      return (
        <div data-slot="combobox-list" className="max-h-60 overflow-y-auto flex flex-col gap-0.5">
          <StudioComboboxContext.Provider value={listCtx}>
            {inner}
          </StudioComboboxContext.Provider>
        </div>
      );
    }
    case "combobox-group": {
      const groupCtx = ctx.comboboxContext
        ? { ...ctx.comboboxContext, inComboboxGroup: true }
        : {
            inCombobox: true,
            inComboboxContent: true,
            inComboboxList: true,
            inComboboxGroup: true,
            open: true,
            value: "",
            query: "",
            multiple: false,
            selectedValues: [],
            onToggleOpen: () => {},
            onSetOpen: () => {},
            onSetQuery: () => {},
            onSelectValue: () => {},
            onClearValue: () => {},
          };
      const inner = slots?.content ? (
        renderSlotOrFallback("content", null)
      ) : (
        <div className="px-2 py-1 text-[10px] text-muted-foreground">
          Drop Combobox Label or Combobox Item
        </div>
      );
      return (
        <div data-slot="combobox-group" className="p-1 flex flex-col gap-0.5">
          <StudioComboboxContext.Provider value={groupCtx}>
            {inner}
          </StudioComboboxContext.Provider>
        </div>
      );
    }
    case "combobox-label": {
      const text = resolvePreviewBinding(source, "label", labelText || "Frameworks").text;
      return (
        <div
          data-slot="combobox-label"
          className="text-muted-foreground px-2 py-1.5 text-xs"
        >
          {text}
        </div>
      );
    }
    case "combobox-item": {
      const itemVal =
        resolvePreviewBinding(source, "value", binding.propMappings?.value || binding.id).text ||
        binding.id;
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        Boolean(binding.propMappings?.disabled),
      );
      const itemLabel = resolvePreviewBinding(
        source,
        "label",
        labelText || itemVal,
      ).text;
      const cbCtx = ctx.comboboxContext;
      if (
        devicePreview &&
        cbCtx?.query.trim() &&
        !itemLabel.toLowerCase().includes(cbCtx.query.trim().toLowerCase())
      ) {
        return null;
      }
      const isSelectedItem = cbCtx?.multiple
        ? cbCtx.selectedValues.includes(itemVal)
        : cbCtx?.value === itemVal;
      return (
        <div
          data-slot="combobox-item"
          data-disabled={isDisabled ? "true" : undefined}
          onClick={
            !isDisabled && cbCtx?.inCombobox
              ? () => cbCtx.onSelectValue(itemVal, itemLabel)
              : undefined
          }
          className={cn(
            "relative flex w-full items-center justify-between rounded-md py-1.5 pr-6 pl-2 text-xs select-none hover:bg-accent hover:text-accent-foreground",
            isDisabled && "pointer-events-none opacity-50",
          )}
        >
          <span className="truncate">{itemLabel}</span>
          {isSelectedItem && <Check className="size-3.5 absolute right-2" />}
        </div>
      );
    }
    case "combobox-separator": {
      return <div data-slot="combobox-separator" className="bg-border/50 -mx-1 my-1 h-px" />;
    }
    case "radio-group": {
      if (slots?.content?.children.length) {
        const defaultVal =
          resolvePreviewBinding(
            source,
            "defaultValue",
            binding.propMappings?.defaultValue !== undefined
              ? String(binding.propMappings.defaultValue)
              : "option-one",
          ).text.trim() || "option-one";
        const orientationRaw = resolvePreviewBinding(
          source,
          "orientation",
          binding.propMappings?.orientation || "vertical",
        ).text;
        const orientation: "vertical" | "horizontal" =
          orientationRaw === "horizontal" ? "horizontal" : "vertical";
        const isDisabled = resolvePreviewBool(
          source,
          "disabled",
          Boolean(binding.propMappings?.disabled),
        );
        return (
          <InteractiveComposableRadioGroup
            defaultValue={defaultVal}
            orientation={orientation}
            disabled={isDisabled}
            devicePreview={devicePreview}
          >
            {renderSlotOrFallback("content", null)}
          </InteractiveComposableRadioGroup>
        );
      }
      const valPrev = resolvePreviewBinding(source, "value", "");
      return (
        <div className="w-full h-full flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-1">
            <InlineBrickText
              ctx={ctx}
              propKey="label"
              target="label"
              value={labelText}
              className="text-[11px] font-medium text-foreground/80 truncate"
            />
            {!devicePreview && valPrev.badgeToken && (
              <span className="text-[9px] font-mono text-sky-400">{valPrev.badgeToken}</span>
            )}
          </div>
          <RadioGroup
            value={devicePreview ? undefined : defaultOptions[0]?.value}
            defaultValue={devicePreview ? defaultOptions[0]?.value : undefined}
            className={cn("gap-1.5", !devicePreview && "pointer-events-none")}
          >
            {defaultOptions.map((opt) => (
              <label key={opt.id} className="flex items-center gap-2 text-xs cursor-pointer">
                <RadioGroupItem value={opt.value} id={`${binding.id}-${opt.id}`} />
                <span className="truncate">{opt.label}</span>
              </label>
            ))}
          </RadioGroup>
        </div>
      );
    }
    case "radio-group-item": {
      const itemVal =
        resolvePreviewBinding(source, "value", binding.propMappings?.value || binding.id).text ||
        binding.id;
      const itemLabel = resolvePreviewBinding(source, "label", binding.label ?? "").text;
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        Boolean(binding.propMappings?.disabled),
      );
      const isInvalid = resolvePreviewBool(
        source,
        "invalid",
        Boolean(binding.propMappings?.invalid),
      );
      const itemEl = (
        <div
          className="inline-flex items-center gap-2"
          onClick={
            !devicePreview && !isDisabled && ctx.radioGroupContext?.inRadioGroup
              ? () => ctx.radioGroupContext?.onSelectValue(itemVal)
              : undefined
          }
        >
          <RadioGroupItem
            value={itemVal}
            disabled={isDisabled}
            aria-invalid={isInvalid || undefined}
            className={cn(!devicePreview && "pointer-events-none")}
          />
          {itemLabel && (
            <span className={cn("text-xs font-medium truncate", isDisabled && "opacity-50")}>
              {itemLabel}
            </span>
          )}
        </div>
      );
      if (ctx.radioGroupContext?.inRadioGroup) {
        return itemEl;
      }
      return <RadioGroup defaultValue={itemVal}>{itemEl}</RadioGroup>;
    }
    case "switch": {
      const checkedPrev = resolvePreviewBinding(source, "checked", "", previewRuntime);
      const initialChecked = resolvePreviewBool(
        source,
        "checked",
        Boolean(binding.propMappings?.defaultChecked),
        previewRuntime,
      );
      const size = binding.propMappings?.switchSize === "sm" ? "sm" : "default";
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        Boolean(binding.propMappings?.disabled),
        previewRuntime,
      );
      const isInvalid = resolvePreviewBool(
        source,
        "invalid",
        Boolean(binding.propMappings?.invalid),
        previewRuntime,
      );
      const target = resolveTwoWayStateTarget(source, "checked");
      const controlledChecked =
        devicePreview && previewRuntime && target
          ? Boolean(previewRuntime.getStateValue(target.stateName, target.storeName))
          : undefined;
      return (
        <PreviewSwitch
          initialChecked={initialChecked}
          controlledChecked={controlledChecked}
          onRuntimeChange={
            devicePreview && previewRuntime
              ? (next) => {
                  if (target) previewRuntime.setStateValue(target.stateName, next, target.storeName);
                  if (studioNode) {
                    previewRuntime.triggerNodeEvent(studioNode, "change", {
                      checked: next,
                      value: next,
                    });
                  }
                }
              : undefined
          }
          size={size}
          disabled={isDisabled}
          invalid={isInvalid}
          devicePreview={devicePreview}
          badgeToken={checkedPrev.badgeToken}
        />
      );
    }
    case "checkbox": {
      const checkedPrev = resolvePreviewBinding(source, "checked", "", previewRuntime);
      const initialChecked = resolvePreviewBool(
        source,
        "checked",
        Boolean(binding.propMappings?.defaultChecked),
        previewRuntime,
      );
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        Boolean(binding.propMappings?.disabled),
        previewRuntime,
      );
      const isInvalid = resolvePreviewBool(
        source,
        "invalid",
        Boolean(binding.propMappings?.invalid),
        previewRuntime,
      );
      const target = resolveTwoWayStateTarget(source, "checked");
      const controlledChecked =
        devicePreview && previewRuntime && target
          ? Boolean(previewRuntime.getStateValue(target.stateName, target.storeName))
          : undefined;
      return (
        <PreviewCheckbox
          initialChecked={initialChecked}
          controlledChecked={controlledChecked}
          onRuntimeChange={
            devicePreview && previewRuntime
              ? (next) => {
                  if (target) previewRuntime.setStateValue(target.stateName, next, target.storeName);
                  if (studioNode) {
                    previewRuntime.triggerNodeEvent(studioNode, "change", {
                      checked: next,
                      value: next,
                    });
                  }
                }
              : undefined
          }
          disabled={isDisabled}
          invalid={isInvalid}
          devicePreview={devicePreview}
          badgeToken={checkedPrev.badgeToken}
        />
      );
    }
    case "slider": {
      const min = resolvePreviewNum(source, "min", 0, previewRuntime);
      const max = resolvePreviewNum(source, "max", 100, previewRuntime);
      const step = resolvePreviewNum(source, "step", 1, previewRuntime);
      const curVal = resolvePreviewNum(source, "value", 50, previewRuntime);
      const target = resolveTwoWayStateTarget(source, "value");
      const rawDefault = resolvePreviewBinding(
        source,
        "defaultValue",
        binding.propMappings?.defaultValue !== undefined
          ? String(binding.propMappings.defaultValue)
          : "",
        previewRuntime,
      ).text.trim();
      const parsedDefaults = rawDefault
        ? rawDefault
            .split(",")
            .map((part) => Number(part.trim()))
            .filter((n) => Number.isFinite(n))
        : [];
      const sliderValues = parsedDefaults.length > 0 ? parsedDefaults : [curVal];
      const orientationRaw = resolvePreviewBinding(
        source,
        "orientation",
        binding.propMappings?.orientation || "horizontal",
        previewRuntime,
      ).text;
      const orientation: "horizontal" | "vertical" =
        orientationRaw === "vertical" ? "vertical" : "horizontal";
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        Boolean(binding.propMappings?.disabled),
        previewRuntime,
      );
      const controlledSlider =
        devicePreview && previewRuntime && target
          ? [Number(previewRuntime.getStateValue(target.stateName, target.storeName)) || 0]
          : undefined;
      return (
        <Slider
          key={
            controlledSlider
              ? `${min}-${max}-${step}-${orientation}`
              : `${sliderValues.join(",")}-${min}-${max}-${step}-${orientation}`
          }
          {...(controlledSlider
            ? { value: controlledSlider }
            : { defaultValue: sliderValues })}
          onValueChange={
            devicePreview && previewRuntime
              ? (vals) => {
                  const next = vals[0] ?? 0;
                  if (target) previewRuntime.setStateValue(target.stateName, next, target.storeName);
                  if (studioNode) {
                    previewRuntime.triggerNodeEvent(studioNode, "change", { value: next });
                  }
                }
              : undefined
          }
          min={min}
          max={max}
          step={step}
          orientation={orientation}
          disabled={isDisabled}
          className={cn(!devicePreview && "pointer-events-none")}
        />
      );
    }
    case "toggle": {
      const isPressed = resolvePreviewBool(source, "pressed", false, previewRuntime);
      const target = resolveTwoWayStateTarget(source, "pressed");
      const controlledPressed =
        devicePreview && previewRuntime && target
          ? Boolean(previewRuntime.getStateValue(target.stateName, target.storeName))
          : undefined;
      const togglePressedProps = devicePreview
        ? controlledPressed !== undefined
          ? { pressed: controlledPressed }
          : { defaultPressed: isPressed }
        : { pressed: isPressed };
      return (
        <Toggle
          {...togglePressedProps}
          onPressedChange={
            devicePreview && previewRuntime
              ? (next) => {
                  if (target) previewRuntime.setStateValue(target.stateName, next, target.storeName);
                  if (studioNode) {
                    previewRuntime.triggerNodeEvent(studioNode, "change", {
                      checked: next,
                      value: next,
                    });
                  }
                }
              : undefined
          }
          variant={(binding.variant as "default" | "outline") || "outline"}
          className={cn(!devicePreview && "pointer-events-none")}
        >
          {labelText}
        </Toggle>
      );
    }
    case "toggle-group": {
      const mode = (resolvePreviewBinding(source, "selectionMode", "single").text === "multiple"
        ? "multiple"
        : "single") as "single" | "multiple";
      return mode === "multiple" ? (
        <ToggleGroup
          type="multiple"
          variant={(binding.variant as "default" | "outline") || "outline"}
          className={cn(!devicePreview && "pointer-events-none")}
        >
          {defaultOptions.map((opt) => (
            <ToggleGroupItem key={opt.id} value={opt.value}>
              {opt.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      ) : (
        <ToggleGroup
          type="single"
          defaultValue={defaultOptions[0]?.value}
          variant={(binding.variant as "default" | "outline") || "outline"}
          className={cn(!devicePreview && "pointer-events-none")}
        >
          {defaultOptions.map((opt) => (
            <ToggleGroupItem key={opt.id} value={opt.value}>
              {opt.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      );
    }
    case "calendar": {
      const valPrev = resolvePreviewBinding(source, "value", "");
      const rawMode = resolvePreviewBinding(
        source,
        "calendarMode",
        studioNode?.propMappings?.calendarMode ?? "single",
      ).text;
      const mode = rawMode === "range" || rawMode === "multiple" ? rawMode : "single";
      const rawCaption = resolvePreviewBinding(
        source,
        "captionLayout",
        studioNode?.propMappings?.captionLayout ?? "label",
      ).text;
      const captionLayout =
        rawCaption === "dropdown" ||
        rawCaption === "dropdown-months" ||
        rawCaption === "dropdown-years"
          ? rawCaption
          : "label";
      const showWeekNumber = resolvePreviewBool(
        source,
        "showWeekNumber",
        studioNode?.propMappings?.showWeekNumber ?? false,
      );
      const showOutsideDays = resolvePreviewBool(
        source,
        "showOutsideDays",
        studioNode?.propMappings?.showOutsideDays ?? true,
      );
      const rawBtnVar = resolvePreviewBinding(
        source,
        "buttonVariant",
        studioNode?.propMappings?.buttonVariant ?? "ghost",
      ).text;
      const buttonVariant =
        rawBtnVar === "outline" || rawBtnVar === "default" || rawBtnVar === "secondary"
          ? rawBtnVar
          : "ghost";
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        studioNode?.propMappings?.disabled ?? false,
      );
      return (
        <PreviewCalendar
          mode={mode}
          captionLayout={captionLayout}
          showWeekNumber={showWeekNumber}
          showOutsideDays={showOutsideDays}
          buttonVariant={buttonVariant}
          disabled={isDisabled}
          badgeToken={valPrev.badgeToken}
          devicePreview={devicePreview}
        />
      );
    }
    case "date-picker": {
      const valPrev = resolvePreviewBinding(source, "value", "");
      const placeholder = resolvePreviewBinding(
        source,
        "placeholder",
        studioNode?.propMappings?.placeholder ?? "Pick a date",
      ).text;
      const rawVariant = resolvePreviewBinding(
        source,
        "datePickerVariant",
        studioNode?.propMappings?.datePickerVariant ?? "button",
      ).text;
      const variant = rawVariant === "input" ? "input" : "button";
      const rawFormat = resolvePreviewBinding(
        source,
        "dateFormat",
        studioNode?.propMappings?.dateFormat ?? "PPP",
      ).text;
      const dateFormat =
        rawFormat === "PP" || rawFormat === "P" || rawFormat === "yyyy-MM-dd"
          ? rawFormat
          : "PPP";
      const rawMode = resolvePreviewBinding(
        source,
        "calendarMode",
        studioNode?.propMappings?.calendarMode ?? "single",
      ).text;
      const mode = rawMode === "range" || rawMode === "multiple" ? rawMode : "single";
      const rawCaption = resolvePreviewBinding(
        source,
        "captionLayout",
        studioNode?.propMappings?.captionLayout ?? "label",
      ).text;
      const captionLayout =
        rawCaption === "dropdown" ||
        rawCaption === "dropdown-months" ||
        rawCaption === "dropdown-years"
          ? rawCaption
          : "label";
      const showWeekNumber = resolvePreviewBool(
        source,
        "showWeekNumber",
        studioNode?.propMappings?.showWeekNumber ?? false,
      );
      const showOutsideDays = resolvePreviewBool(
        source,
        "showOutsideDays",
        studioNode?.propMappings?.showOutsideDays ?? true,
      );
      const rawBtnVar = resolvePreviewBinding(
        source,
        "buttonVariant",
        studioNode?.propMappings?.buttonVariant ?? "ghost",
      ).text;
      const buttonVariant =
        rawBtnVar === "outline" || rawBtnVar === "default" || rawBtnVar === "secondary"
          ? rawBtnVar
          : "ghost";
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        studioNode?.propMappings?.disabled ?? false,
      );
      return (
        <PreviewDatePicker
          variant={variant}
          dateFormat={dateFormat}
          placeholder={placeholder}
          mode={mode}
          captionLayout={captionLayout}
          showWeekNumber={showWeekNumber}
          showOutsideDays={showOutsideDays}
          buttonVariant={buttonVariant}
          disabled={isDisabled}
          badgeToken={valPrev.badgeToken}
          devicePreview={devicePreview}
        />
      );
    }
    case "field": {
      const desc = resolvePreviewBinding(source, "description", "").text;
      const err = resolvePreviewBinding(source, "error", "").text;
      const orient = resolvePreviewBinding(source, "orientation", "vertical").text as "vertical" | "horizontal";
      return (
        <Field orientation={orient} className="w-full">
          <FieldLabel>
            <InlineBrickText ctx={ctx} propKey="label" target="label" value={labelText} />
          </FieldLabel>
          {renderSlotOrFallback(
            "control",
            <Input
              readOnly={!devicePreview}
              placeholder="Field control..."
              className={cn("h-8 text-xs", !devicePreview && "pointer-events-none")}
            />,
          )}
          {(desc || (!devicePreview && !ctx.readOnly)) && (
            <FieldDescription>
              <InlineBrickText
                ctx={ctx}
                propKey="description"
                target="description"
                value={desc || "Helper description"}
                className={!desc ? "opacity-50 italic" : undefined}
              />
            </FieldDescription>
          )}
          {err && <FieldError>{err}</FieldError>}
        </Field>
      );
    }
    case "questionnaire": {
      const contentChildren = slots?.content?.children || [];
      const stepItems = contentChildren
        .filter((c): c is typeof c & { nodeType: "component" } =>
          c.nodeType === "component" && c.componentType === "questionnaire-item",
        )
        .map((c, idx) => ({
          name: c.propMappings?.value || c.label || `step-${idx + 1}`,
          required: Boolean(c.propMappings?.required),
        }));
      const shortcuts = resolvePreviewBool(
        source,
        "shortcuts",
        studioNode?.propMappings?.shortcuts ?? false,
      );
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        studioNode?.propMappings?.disabled ?? false,
      );
      return (
        <PreviewQuestionnaire
          stepItems={stepItems}
          shortcuts={shortcuts}
          disabled={isDisabled}
          devicePreview={devicePreview}
        >
          {renderSlotOrFallback(
            "content",
            <div className="text-xs text-muted-foreground">Empty Questionnaire</div>,
          )}
        </PreviewQuestionnaire>
      );
    }
    case "questionnaire-progress": {
      const qCtx = React.useContext(StudioQuestionnaireContext);
      const step = (qCtx?.activeStep ?? 0) + 1;
      const total = qCtx?.totalSteps ?? 1;
      const pct = Math.round((step / total) * 100);
      return (
        <div data-slot="questionnaire-progress" className="w-full space-y-1">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Step {step} of {total}</span>
            <span>{pct}%</span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-1.5 w-full rounded-full bg-muted overflow-hidden"
          >
            <div
              className="h-full bg-primary transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      );
    }
    case "questionnaire-item": {
      const qCtx = React.useContext(StudioQuestionnaireContext);
      const name = resolvePreviewBinding(
        source,
        "value",
        studioNode?.propMappings?.value ?? (labelText || "step-1"),
      ).text;
      const required = resolvePreviewBool(
        source,
        "required",
        studioNode?.propMappings?.required ?? false,
      );
      const multiple = resolvePreviewBool(
        source,
        "multiple",
        studioNode?.propMappings?.multiple ?? false,
      );
      const stepIndex = qCtx ? Math.max(0, qCtx.stepNames.indexOf(name)) : 0;
      const isActive = !qCtx || qCtx.activeStep === stepIndex;
      if (qCtx && devicePreview && !isActive) {
        return null;
      }
      if (qCtx && !devicePreview && stepIndex > 0) {
        return (
          <div
            data-slot="questionnaire-item"
            className="rounded-md border border-dashed border-border/60 p-2 opacity-60 text-[11px] text-muted-foreground"
          >
            Step {stepIndex + 1}: {name}
          </div>
        );
      }
      return (
        <StudioQuestionnaireItemContext.Provider value={{ name, required, multiple, stepIndex }}>
          <fieldset data-slot="questionnaire-item" className="space-y-2 border-0 p-0 m-0">
            {renderSlotOrFallback("content", null)}
          </fieldset>
        </StudioQuestionnaireItemContext.Provider>
      );
    }
    case "questionnaire-title": {
      const title = resolvePreviewBinding(source, "label", labelText || "Question").text;
      return (
        <legend data-slot="questionnaire-title" className="text-sm font-semibold leading-snug">
          {title}
        </legend>
      );
    }
    case "questionnaire-description": {
      const desc = resolvePreviewBinding(source, "label", labelText || "").text;
      if (!desc) return null;
      return (
        <p data-slot="questionnaire-description" className="text-xs text-muted-foreground">
          {desc}
        </p>
      );
    }
    case "questionnaire-choices": {
      return (
        <div data-slot="questionnaire-choices" className="flex flex-col gap-2 pt-1">
          {renderSlotOrFallback("content", null)}
        </div>
      );
    }
    case "questionnaire-choice": {
      const qCtx = React.useContext(StudioQuestionnaireContext);
      const itemCtx = React.useContext(StudioQuestionnaireItemContext);
      const label = resolvePreviewBinding(source, "label", labelText || "Choice").text;
      const desc = resolvePreviewBinding(
        source,
        "description",
        studioNode?.propMappings?.descriptionBinding ?? "",
      ).text;
      const val = resolvePreviewBinding(
        source,
        "value",
        studioNode?.propMappings?.value ?? label.toLowerCase(),
      ).text;
      const itemName = itemCtx?.name ?? "step-1";
      const isMultiple = itemCtx?.multiple ?? false;
      const isSelected = Boolean(qCtx?.answers[itemName]?.includes(val));
      return (
        <button
          type="button"
          data-slot="questionnaire-choice"
          data-state={isSelected ? "checked" : "unchecked"}
          disabled={!devicePreview}
          onClick={() => qCtx?.selectChoice(itemName, val, isMultiple)}
          className={cn(
            "w-full text-left rounded-md border px-3 py-2 text-xs transition-colors flex flex-col gap-0.5",
            isSelected
              ? "border-primary bg-primary/5 text-foreground"
              : "border-border bg-background hover:bg-muted/50",
            devicePreview && "cursor-pointer",
            !devicePreview && "pointer-events-none",
          )}
        >
          <span className="font-medium">{label}</span>
          {desc && <span className="text-muted-foreground">{desc}</span>}
        </button>
      );
    }
    case "questionnaire-input": {
      const qCtx = React.useContext(StudioQuestionnaireContext);
      const itemCtx = React.useContext(StudioQuestionnaireItemContext);
      const placeholder = resolvePreviewBinding(
        source,
        "placeholder",
        studioNode?.propMappings?.placeholder ?? "Type another answer...",
      ).text;
      const ariaLabel = resolvePreviewBinding(source, "label", labelText || "Another answer").text;
      const itemName = itemCtx?.name ?? "step-1";
      const val = qCtx?.freeform[itemName] ?? "";
      return (
        <Input
          data-slot="questionnaire-input"
          aria-label={ariaLabel}
          placeholder={placeholder}
          readOnly={!devicePreview}
          value={val}
          onChange={(e) => qCtx?.setFreeformValue(itemName, e.target.value)}
          className={cn("h-8 text-xs", !devicePreview && "pointer-events-none")}
        />
      );
    }
    case "questionnaire-error": {
      const qCtx = React.useContext(StudioQuestionnaireContext);
      const staticErr = resolvePreviewBinding(source, "label", "").text;
      const activeErr = devicePreview ? qCtx?.error : staticErr;
      if (!activeErr) return null;
      return (
        <p data-slot="questionnaire-error" className="text-xs font-medium text-destructive">
          {activeErr}
        </p>
      );
    }
    case "questionnaire-actions": {
      return (
        <div
          data-slot="questionnaire-actions"
          className="flex items-center justify-end gap-2 pt-2 border-t border-border/50"
        >
          {renderSlotOrFallback("content", null)}
        </div>
      );
    }
    case "questionnaire-previous": {
      const qCtx = React.useContext(StudioQuestionnaireContext);
      const label = resolvePreviewBinding(source, "label", labelText || "Previous").text;
      const isFirst = (qCtx?.activeStep ?? 0) === 0;
      return (
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-slot="questionnaire-previous"
          disabled={!devicePreview || isFirst}
          onClick={() => qCtx?.goPrev()}
          className={cn("h-7 text-xs mr-auto", !devicePreview && "pointer-events-none")}
        >
          {label}
        </Button>
      );
    }
    case "questionnaire-skip": {
      const qCtx = React.useContext(StudioQuestionnaireContext);
      const label = resolvePreviewBinding(source, "label", labelText || "Skip").text;
      const isLast = (qCtx?.activeStep ?? 0) >= (qCtx?.totalSteps ?? 1) - 1;
      return (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-slot="questionnaire-skip"
          disabled={!devicePreview || isLast}
          onClick={() => qCtx?.goSkip()}
          className={cn("h-7 text-xs", !devicePreview && "pointer-events-none")}
        >
          {label}
        </Button>
      );
    }
    case "questionnaire-next": {
      const qCtx = React.useContext(StudioQuestionnaireContext);
      const label = resolvePreviewBinding(source, "label", labelText || "Next").text;
      const isLast = (qCtx?.activeStep ?? 0) >= (qCtx?.totalSteps ?? 1) - 1;
      if (devicePreview && isLast) return null;
      return (
        <Button
          type="button"
          variant="default"
          size="sm"
          data-slot="questionnaire-next"
          disabled={!devicePreview}
          onClick={() => qCtx?.goNext()}
          className={cn("h-7 text-xs", !devicePreview && "pointer-events-none")}
        >
          {label}
        </Button>
      );
    }
    case "questionnaire-submit": {
      const qCtx = React.useContext(StudioQuestionnaireContext);
      const label = resolvePreviewBinding(source, "label", labelText || "Submit").text;
      const isLast = (qCtx?.activeStep ?? 0) >= (qCtx?.totalSteps ?? 1) - 1;
      if (devicePreview && !isLast) return null;
      return (
        <Button
          type="button"
          variant="default"
          size="sm"
          data-slot="questionnaire-submit"
          disabled={!devicePreview}
          onClick={() => qCtx?.submit()}
          className={cn("h-7 text-xs", !devicePreview && "pointer-events-none")}
        >
          {qCtx?.submitted ? "Submitted" : label}
        </Button>
      );
    }
    default:
      return undefined;
  }
}
