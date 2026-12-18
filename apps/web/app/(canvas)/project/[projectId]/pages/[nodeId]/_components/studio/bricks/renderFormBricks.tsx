"use client";

import React, { useState } from "react";
import { Button } from "@workspace/ui/components/button";
import { ButtonGroup } from "@workspace/ui/components/button-group";
import { Input } from "@workspace/ui/components/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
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
  SelectItem,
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
import { Check, ChevronsUpDown } from "lucide-react";
import { StudioLucideIcon } from "../studioIcons";
import { cn } from "@workspace/ui/lib/utils";
import {
  resolvePreviewBinding,
  resolvePreviewBool,
  resolvePreviewNum,
} from "../studioBindingPreview";
import type { BrickCollectionOption, StudioBrickRenderContext } from "./brickRendererTypes";
import { InlineBrickText } from "./InlineBrickText";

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
  labelText,
  badgeToken,
  devicePreview,
}: {
  labelText: string;
  badgeToken?: string;
  devicePreview: boolean;
}) {
  const [selectedDay, setSelectedDay] = useState(9);
  const weekdays = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

  return (
    <div
      className={cn(
        "w-fit rounded-md border bg-card p-3 space-y-2",
        !devicePreview && "pointer-events-none",
      )}
    >
      <div className="flex items-center justify-between text-xs font-medium">
        <span>{labelText || "Calendar"}</span>
        {!devicePreview && badgeToken && (
          <span className="text-[9px] font-mono text-sky-400">{badgeToken}</span>
        )}
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-muted-foreground">
        {weekdays.map((d) => (
          <span key={d} className="w-6">{d}</span>
        ))}
        {Array.from({ length: 14 }).map((_, i) => {
          const day = i + 1;
          const isActive = day === selectedDay;
          return (
            <button
              key={i}
              type="button"
              disabled={!devicePreview}
              onClick={devicePreview ? () => setSelectedDay(day) : undefined}
              className={cn(
                "w-6 h-6 rounded-md flex items-center justify-center transition-colors",
                isActive
                  ? "bg-primary text-primary-foreground font-medium"
                  : "text-foreground/80 hover:bg-muted",
                devicePreview && "cursor-pointer",
              )}
            >
              {day}
            </button>
          );
        })}
      </div>
    </div>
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
    buttonJustifyClass,
    defaultOptions,
    renderSlotOrFallback,
    onNavigateRoute,
  } = ctx;

  switch (binding.componentType) {
    case "button": {
      const iconName = resolvePreviewBinding(source, "icon", "").text.trim();
      const iconPos = resolvePreviewBinding(source, "iconPosition", "left").text;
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
      const sizeVal = resolvePreviewBinding(source, "buttonSize", binding.propMappings?.buttonSize || "default").text;
      const isLoading = resolvePreviewBool(source, "loading", false);
      const isIconOnly = sizeVal === "icon" && Boolean(iconName);
      const linkTo = studioNode?.linkTo;
      const btnVariant =
        (binding.variant as "default" | "secondary" | "outline" | "destructive" | "ghost" | "link") || "default";
      const btnSize = (sizeVal as "default" | "sm" | "lg" | "icon") || "default";
      const btnClassName = cn(
        "w-full h-full gap-1.5",
        !devicePreview && "pointer-events-none",
        buttonJustifyClass,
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
            onClick={linkTo && onNavigateRoute ? () => onNavigateRoute(linkTo) : undefined}
            className={btnClassName}
          >
            {btnContent}
          </AlertBtn>
        );
      }

      const buttonNode = (
        <Button
          type="button"
          variant={btnVariant}
          size={btnSize}
          aria-label={isIconOnly ? labelText : undefined}
          onClick={
            devicePreview && linkTo && onNavigateRoute
              ? () => onNavigateRoute(linkTo)
              : undefined
          }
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
      const hasLabel = resolvePreviewBool(source, "hasLabel", binding.propMappings?.hasLabel ?? false);
      const placeholder = resolvePreviewBinding(source, "placeholder", `Enter ${labelText}...`).text;
      const inputType = resolvePreviewBinding(source, "inputType", "text").text;
      const valPrev = resolvePreviewBinding(source, "value", "");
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
            readOnly={!devicePreview}
            type={inputType}
            placeholder={
              !devicePreview && valPrev.isBound ? `${placeholder} (${valPrev.text})` : placeholder
            }
            className={cn("h-8 text-xs", !devicePreview && "pointer-events-none")}
          />
        </div>
      );
    }
    case "input-group": {
      const prefix = resolvePreviewBinding(source, "prefixText", "https://").text;
      const suffix = resolvePreviewBinding(source, "suffixText", "").text;
      const placeholder = resolvePreviewBinding(source, "placeholder", "example.com").text;
      const iconName = resolvePreviewBinding(source, "icon", "").text.trim();
      const valPrev = resolvePreviewBinding(source, "value", "");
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
            <InputGroupInput readOnly={!devicePreview} placeholder={placeholder} className="text-xs" />
            {suffix && (
              <InputGroupAddon align="inline-end">
                <InputGroupText>{suffix}</InputGroupText>
              </InputGroupAddon>
            )}
          </InputGroup>
        </div>
      );
    }
    case "input-otp": {
      const len = Math.max(3, Math.min(8, resolvePreviewNum(source, "maxLength", 6)));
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
    case "textarea": {
      const placeholder = resolvePreviewBinding(source, "placeholder", labelText).text;
      const valPrev = resolvePreviewBinding(source, "value", "");
      return (
        <div className="w-full h-full flex flex-col gap-1">
          {!devicePreview && valPrev.badgeToken && (
            <span className="text-[9px] font-mono text-sky-400 self-end">{valPrev.badgeToken}</span>
          )}
          <Textarea
            readOnly={!devicePreview}
            placeholder={placeholder}
            className={cn(
              "w-full flex-1 min-h-[60px] text-xs resize-none",
              !devicePreview && "pointer-events-none",
            )}
          />
        </div>
      );
    }
    case "select": {
      const placeholder = resolvePreviewBinding(source, "placeholder", labelText).text;
      const valPrev = resolvePreviewBinding(source, "value", "");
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
    case "combobox": {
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
    case "radio-group": {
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
    case "switch": {
      const checkedPrev = resolvePreviewBinding(source, "checked", "");
      const isChecked = resolvePreviewBool(source, "checked", true);
      return (
        <label className="w-full h-full flex items-center justify-between gap-2 px-2 text-xs cursor-pointer">
          <div className="flex items-center gap-2 min-w-0">
            <Switch
              checked={devicePreview ? undefined : isChecked}
              defaultChecked={devicePreview ? isChecked : undefined}
              className={cn(!devicePreview && "pointer-events-none")}
            />
            <InlineBrickText
              ctx={ctx}
              propKey="label"
              target="label"
              value={labelText}
              className="truncate font-medium"
            />
          </div>
          {!devicePreview && checkedPrev.badgeToken && (
            <span className="text-[9px] font-mono text-sky-400 shrink-0">{checkedPrev.badgeToken}</span>
          )}
        </label>
      );
    }
    case "checkbox": {
      const checkedPrev = resolvePreviewBinding(source, "checked", "");
      const isChecked = resolvePreviewBool(source, "checked", true);
      return (
        <label className="w-full h-full flex items-center justify-between gap-2 px-2 text-xs cursor-pointer">
          <div className="flex items-center gap-2 min-w-0">
            <Checkbox
              checked={devicePreview ? undefined : isChecked}
              defaultChecked={devicePreview ? isChecked : undefined}
              className={cn(!devicePreview && "pointer-events-none")}
            />
            <InlineBrickText
              ctx={ctx}
              propKey="label"
              target="label"
              value={labelText}
              className="truncate font-medium"
            />
          </div>
          {!devicePreview && checkedPrev.badgeToken && (
            <span className="text-[9px] font-mono text-sky-400 shrink-0">{checkedPrev.badgeToken}</span>
          )}
        </label>
      );
    }
    case "slider": {
      const min = resolvePreviewNum(source, "min", 0);
      const max = resolvePreviewNum(source, "max", 100);
      const valPrev = resolvePreviewBinding(source, "value", "");
      const curVal = resolvePreviewNum(source, "value", 60);
      return (
        <div className="w-full h-full flex flex-col justify-center gap-2 px-2">
          <div className="flex items-center justify-between gap-1">
            <InlineBrickText
              ctx={ctx}
              propKey="label"
              target="label"
              value={labelText}
              className="text-[11px] font-medium truncate"
            />
            <span className="text-[9px] font-mono text-sky-400">
              {(!devicePreview && valPrev.badgeToken) || `${curVal}`}
            </span>
          </div>
          <Slider
            defaultValue={[curVal]}
            min={min}
            max={max}
            className={cn(!devicePreview && "pointer-events-none")}
          />
        </div>
      );
    }
    case "toggle": {
      const isPressed = resolvePreviewBool(source, "pressed", false);
      return (
        <Toggle
          pressed={devicePreview ? undefined : isPressed}
          defaultPressed={devicePreview ? isPressed : undefined}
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
      return (
        <PreviewCalendar
          labelText={labelText}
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
    default:
      return undefined;
  }
}
