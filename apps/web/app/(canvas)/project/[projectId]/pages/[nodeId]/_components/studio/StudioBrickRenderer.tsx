"use client";

import React from "react";
import { motion } from "framer-motion";
import {
  ComponentElementBinding,
  CustomStudioComponent,
  DesignStyleConfig,
  MotionPreset,
  SectionComponentBinding,
  StudioComponentNode,
  StudioFrameNode,
} from "@workspace/canvas";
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
import { Badge } from "@workspace/ui/components/badge";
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
import { Progress } from "@workspace/ui/components/progress";
import { Alert, AlertDescription, AlertTitle } from "@workspace/ui/components/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui/components/avatar";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { Spinner } from "@workspace/ui/components/spinner";
import { Kbd } from "@workspace/ui/components/kbd";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@workspace/ui/components/empty";
import { Separator } from "@workspace/ui/components/separator";
import { AspectRatio } from "@workspace/ui/components/aspect-ratio";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@workspace/ui/components/accordion";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@workspace/ui/components/collapsible";
import { ScrollArea } from "@workspace/ui/components/scroll-area";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui/components/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@workspace/ui/components/alert-dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@workspace/ui/components/sheet";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@workspace/ui/components/popover";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@workspace/ui/components/hover-card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@workspace/ui/components/breadcrumb";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@workspace/ui/components/pagination";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@workspace/ui/components/sidebar";
import {
  ChevronsUpDown,
  ChevronDown,
  MessageSquare,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  PanelTop,
  Sparkles,
} from "lucide-react";
import {
  resolveTopbarDisplayItems,
} from "./studioLayoutUtils";
import { StudioSidebarPreview, StudioSidebarPreviewContext } from "./StudioSidebarPreview";
import { resolveSidebarLucideIcon } from "./studioSidebarIcons";
import {
  resolvePreviewBinding,
  resolvePreviewBool,
  resolvePreviewNum,
} from "./studioBindingPreview";
import { cn } from "@workspace/ui/lib/utils";

const RADIUS_PX: Record<string, string> = {
  none: "0px",
  sm: "4px",
  md: "8px",
  lg: "12px",
  xl: "16px",
  full: "9999px",
};

export const LIGHT_PREVIEW_CSS_VARS = {
  "--background": "oklch(1 0 0)",
  "--foreground": "oklch(0.141 0.005 285.823)",
  "--card": "oklch(1 0 0)",
  "--card-foreground": "oklch(0.141 0.005 285.823)",
  "--popover": "oklch(1 0 0)",
  "--popover-foreground": "oklch(0.141 0.005 285.823)",
  "--primary": "oklch(0.21 0.006 285.885)",
  "--primary-foreground": "oklch(0.985 0 0)",
  "--secondary": "oklch(0.967 0.001 286.375)",
  "--secondary-foreground": "oklch(0.21 0.006 285.885)",
  "--muted": "oklch(0.967 0.001 286.375)",
  "--muted-foreground": "oklch(0.552 0.016 285.938)",
  "--accent": "oklch(0.967 0.001 286.375)",
  "--accent-foreground": "oklch(0.21 0.006 285.885)",
  "--border": "oklch(0.92 0.004 286.32)",
  "--input": "oklch(0.92 0.004 286.32)",
  "--ring": "oklch(0.705 0.015 286.067)",
} as React.ComponentProps<typeof PopoverContent>["style"];

export const StudioPreviewThemeContext = React.createContext<{
  darkPreview: boolean;
} | null>(null);

const StudioPopoverContext = React.createContext<boolean>(false);

class SafeSidebarMenuButton extends React.Component<
  {
    isActive?: boolean;
    tooltip?: string;
    children: React.ReactNode;
  },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div
          data-slot="sidebar-menu-button"
          data-active={this.props.isActive ? "true" : undefined}
          className="flex w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
          {this.props.children}
        </div>
      );
    }
    return (
      <SidebarMenuButton isActive={this.props.isActive} tooltip={this.props.tooltip}>
        {this.props.children}
      </SidebarMenuButton>
    );
  }
}

function StudioSidebarTriggerBrick({ label }: { label?: string }) {
  const ctx = React.useContext(StudioSidebarPreviewContext);
  const side = ctx?.side ?? "left";
  const collapsed = ctx?.collapsed ?? false;

  return (
    <button
      type="button"
      onClick={(e) => {
        if (ctx) {
          e.stopPropagation();
          ctx.toggle();
        }
      }}
      title={label || (collapsed ? "Expand Sidebar" : "Collapse Sidebar")}
      aria-label={label || "Toggle Sidebar"}
      className="h-7 w-7 rounded-md border border-sidebar-border/60 bg-background/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground text-sidebar-foreground/80 flex items-center justify-center shrink-0 cursor-pointer"
    >
      {ctx ? (
        side === "right" ? (
          collapsed ? <PanelRightOpen className="w-3.5 h-3.5" /> : <PanelRightClose className="w-3.5 h-3.5" />
        ) : collapsed ? (
          <PanelLeftOpen className="w-3.5 h-3.5" />
        ) : (
          <PanelLeftClose className="w-3.5 h-3.5" />
        )
      ) : (
        <PanelLeft className="w-3.5 h-3.5" />
      )}
    </button>
  );
}

const FONT_SIZE_CSS: Record<string, string> = {
  xs: "12px",
  sm: "14px",
  base: "16px",
  lg: "18px",
  xl: "20px",
  "2xl": "24px",
  "3xl": "30px",
};

const SHADOW_CSS: Record<string, string> = {
  none: "none",
  sm: "0 1px 2px 0 rgb(0 0 0 / 0.05)",
  md: "0 4px 6px -1px rgb(0 0 0 / 0.1)",
  lg: "0 10px 15px -3px rgb(0 0 0 / 0.12)",
};

export function styleConfigToReactStyle(style?: DesignStyleConfig): React.CSSProperties {
  if (!style) return {};
  const css: React.CSSProperties = {};
  if (style.background) css.backgroundColor = style.background;
  if (style.textColor) css.color = style.textColor;
  if (style.borderColor || style.borderWidth) {
    css.border = `${style.borderWidth || "1"}px solid ${style.borderColor || "hsl(var(--border))"}`;
  }
  if (style.borderRadius && RADIUS_PX[style.borderRadius]) {
    css.borderRadius = RADIUS_PX[style.borderRadius];
  }
  if (style.shadow && SHADOW_CSS[style.shadow]) {
    css.boxShadow = SHADOW_CSS[style.shadow];
  }
  if (style.padding) {
    css.padding = /^\d+$/.test(style.padding.trim()) ? `${Number(style.padding) * 4}px` : style.padding;
  }
  if (style.fontSize && FONT_SIZE_CSS[style.fontSize]) {
    css.fontSize = FONT_SIZE_CSS[style.fontSize];
  }
  if (style.fontWeight) {
    css.fontWeight = style.fontWeight;
  }
  if (style.textAlign) {
    css.textAlign = style.textAlign;
  }
  if (style.opacity !== undefined) {
    css.opacity = style.opacity;
  }
  return css;
}

export function resolveMotionAnimation(motionPreset?: MotionPreset) {
  if (!motionPreset || motionPreset.preset === "none") return {};
  const duration = (motionPreset.durationMs ?? 250) / 1000;
  const delay = (motionPreset.delayMs ?? 0) / 1000;
  const transition = { duration, delay };

  switch (motionPreset.preset) {
    case "fade":
      return { initial: { opacity: 0 }, animate: { opacity: 1 }, transition };
    case "slide-up":
      return { initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0 }, transition };
    case "slide-down":
      return { initial: { opacity: 0, y: -16 }, animate: { opacity: 1, y: 0 }, transition };
    case "slide-left":
      return { initial: { opacity: 0, x: 16 }, animate: { opacity: 1, x: 0 }, transition };
    case "slide-right":
      return { initial: { opacity: 0, x: -16 }, animate: { opacity: 1, x: 0 }, transition };
    case "scale":
      return { initial: { opacity: 0, scale: 0.94 }, animate: { opacity: 1, scale: 1 }, transition };
    case "hover-lift":
      return { whileHover: { y: -4, scale: motionPreset.hoverScale ?? 1.02 }, transition };
    case "spring":
      return {
        initial: { opacity: 0, scale: 0.95 },
        animate: { opacity: 1, scale: 1 },
        transition: { type: "spring" as const, stiffness: 260, damping: 20, delay },
      };
    default:
      return {};
  }
}

interface StudioBrickRendererProps {
  binding: SectionComponentBinding;
  studioNode?: StudioComponentNode;
  customComponents?: CustomStudioComponent[];
  motionReplayKey?: number;
  fillSidebarWidth?: boolean;
  disableSidebarWidthTransition?: boolean;
  readOnly?: boolean;
  devicePreview?: boolean;
  renderSlotFrame?: (slotFrame: StudioFrameNode, slotKey: string) => React.ReactNode;
  onOpenOverlay?: (bindingId: string) => void;
}

export function StudioBrickRenderer({
  binding,
  studioNode,
  customComponents = [],
  motionReplayKey = 0,
  fillSidebarWidth,
  disableSidebarWidthTransition = false,
  readOnly = false,
  devicePreview = false,
  renderSlotFrame,
  onOpenOverlay,
}: StudioBrickRendererProps) {
  const inPopoverContext = React.useContext(StudioPopoverContext);
  const previewTheme = React.useContext(StudioPreviewThemeContext);
  const source: StudioComponentNode | SectionComponentBinding = studioNode ?? binding;
  const labelPrev = resolvePreviewBinding(
    source,
    "label",
    binding.label || binding.name || binding.componentType,
  );
  const labelText = labelPrev.text;
  const inlineStyle = styleConfigToReactStyle(binding.style);
  const hasMotion = Boolean(binding.motionPreset && binding.motionPreset.preset !== "none");
  const motionProps = hasMotion ? resolveMotionAnimation(binding.motionPreset) : {};
  const buttonJustifyClass =
    binding.style?.textAlign === "left"
      ? "justify-start"
      : binding.style?.textAlign === "right"
        ? "justify-end"
        : binding.style?.textAlign === "center"
          ? "justify-center"
          : "";
  const slots = studioNode?.slots;
  const collection = studioNode?.collectionConfig;

  const renderInnerElement = (el: ComponentElementBinding) => {
    const elLabel = el.label || el.name || el.elementType;
    switch (el.elementType) {
      case "button":
        return (
          <Button
            key={el.id}
            size="sm"
            variant={(el.variant as "default" | "secondary" | "outline" | "destructive" | "ghost") || "default"}
            className="pointer-events-none"
          >
            {elLabel}
          </Button>
        );
      case "input":
        return (
          <Input
            key={el.id}
            placeholder={el.placeholder || elLabel}
            readOnly
            className="h-8 text-xs pointer-events-none"
          />
        );
      case "badge":
        return (
          <Badge key={el.id} variant={(el.variant as "default" | "secondary" | "outline" | "destructive") || "secondary"}>
            {elLabel}
          </Badge>
        );
      case "switch":
        return (
          <div key={el.id} className="flex items-center gap-2 text-xs">
            <Switch checked={false} />
            <span>{elLabel}</span>
          </div>
        );
      default:
        return (
          <div key={el.id} className="text-xs text-muted-foreground px-2 py-1 rounded border border-border/50 bg-background/50">
            {elLabel}
          </div>
        );
    }
  };

  const renderSlotOrFallback = (slotKey: string, fallbackNode: React.ReactNode) => {
    const slotFrame = slots?.[slotKey];
    if (slotFrame && renderSlotFrame) {
      return renderSlotFrame(slotFrame, slotKey);
    }
    return fallbackNode;
  };

  const renderBody = () => {
    // Custom component preview
    if (binding.componentType === "custom" || binding.customComponentId) {
      const custom = customComponents.find(
        (c) => c.id === binding.customComponentId || c.name === binding.name,
      );
      if (custom) {
        return (
          <div
            className="w-full h-full p-3 rounded-lg border border-primary/30 bg-card flex flex-col justify-between overflow-hidden"
            style={styleConfigToReactStyle(custom.style)}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-primary" />
                {custom.name}
              </span>
              <Badge variant="outline" className="text-[9px] px-1.5 py-0">
                {custom.mode === "code" ? "TSX Custom" : "Prefab"}
              </Badge>
            </div>
            {custom.elements && custom.elements.length > 0 ? (
              <div className="flex flex-col gap-1.5 mt-2">
                {custom.elements.map((el) => renderInnerElement(el))}
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground truncate mt-1">
                {custom.description || "Custom reusable Lego brick"}
              </p>
            )}
          </div>
        );
      }
    }

    const defaultOptions = collection?.options || [
      { id: "opt-1", label: "Option 1", value: "option-1" },
      { id: "opt-2", label: "Option 2", value: "option-2" },
    ];

    switch (binding.componentType) {
      case "button": {
        const sizeVal = resolvePreviewBinding(source, "buttonSize", binding.propMappings?.buttonSize || "default").text;
        const isLoading = resolvePreviewBool(source, "loading", false);
        return (
          <Button
            variant={(binding.variant as "default" | "secondary" | "outline" | "destructive" | "ghost" | "link") || "default"}
            size={(sizeVal as "default" | "sm" | "lg" | "icon") || "default"}
            className={cn("w-full h-full pointer-events-none gap-1.5", buttonJustifyClass)}
          >
            {isLoading && <Spinner className="size-3" />}
            {labelText}
          </Button>
        );
      }
      case "button-group": {
        const orient = resolvePreviewBinding(source, "orientation", "horizontal").text as "horizontal" | "vertical";
        return (
          <ButtonGroup orientation={orient} className="pointer-events-none">
            {defaultOptions.map((opt) => (
              <Button key={opt.id} variant={(binding.variant as "default" | "outline") || "outline"} size="sm">
                {opt.label}
              </Button>
            ))}
          </ButtonGroup>
        );
      }
      case "input": {
        const hasLabel = resolvePreviewBool(source, "hasLabel", binding.propMappings?.hasLabel ?? true);
        const placeholder = resolvePreviewBinding(source, "placeholder", `Enter ${labelText}...`).text;
        const inputType = resolvePreviewBinding(source, "inputType", "text").text;
        const valPrev = resolvePreviewBinding(source, "value", "");
        return (
          <div className="w-full h-full flex flex-col justify-center gap-1">
            {hasLabel && (
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-medium text-foreground/80 truncate">{labelText}</span>
                {valPrev.badgeToken && (
                  <span className="text-[9px] font-mono text-sky-400 truncate">{valPrev.badgeToken}</span>
                )}
              </div>
            )}
            <Input
              readOnly
              type={inputType}
              placeholder={valPrev.isBound ? `${placeholder} (${valPrev.text})` : placeholder}
              className="h-8 text-xs pointer-events-none"
            />
          </div>
        );
      }
      case "input-group": {
        const prefix = resolvePreviewBinding(source, "prefixText", "https://").text;
        const suffix = resolvePreviewBinding(source, "suffixText", "").text;
        const placeholder = resolvePreviewBinding(source, "placeholder", "example.com").text;
        const valPrev = resolvePreviewBinding(source, "value", "");
        return (
          <div className="w-full h-full flex flex-col justify-center gap-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-medium text-foreground/80 truncate">{labelText}</span>
              {valPrev.badgeToken && (
                <span className="text-[9px] font-mono text-sky-400 truncate">{valPrev.badgeToken}</span>
              )}
            </div>
            <InputGroup className="h-8 pointer-events-none">
              {prefix && (
                <InputGroupAddon align="inline-start">
                  <InputGroupText>{prefix}</InputGroupText>
                </InputGroupAddon>
              )}
              <InputGroupInput readOnly placeholder={placeholder} className="text-xs" />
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
          <div className="w-full h-full flex flex-col justify-center gap-1.5">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-medium text-foreground/80 truncate">{labelText}</span>
              {valPrev.badgeToken && (
                <span className="text-[9px] font-mono text-sky-400">{valPrev.badgeToken}</span>
              )}
            </div>
            <div className="flex items-center pointer-events-none">
              {Array.from({ length: len }).map((_, idx) => (
                <div
                  key={idx}
                  className="size-7 border-y border-r first:border-l first:rounded-l-md last:rounded-r-md border-input bg-input/20 flex items-center justify-center text-xs font-mono text-muted-foreground"
                >
                  •
                </div>
              ))}
            </div>
          </div>
        );
      }
      case "textarea": {
        const placeholder = resolvePreviewBinding(source, "placeholder", labelText).text;
        const valPrev = resolvePreviewBinding(source, "value", "");
        return (
          <div className="w-full h-full flex flex-col gap-1">
            {valPrev.badgeToken && (
              <span className="text-[9px] font-mono text-sky-400 self-end">{valPrev.badgeToken}</span>
            )}
            <Textarea
              readOnly
              placeholder={placeholder}
              className="w-full flex-1 min-h-[60px] text-xs resize-none pointer-events-none"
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
              <span className="text-[11px] font-medium text-foreground/80 truncate">{labelText}</span>
              {valPrev.badgeToken && (
                <span className="text-[9px] font-mono text-sky-400 truncate">{valPrev.badgeToken}</span>
              )}
            </div>
            <Select>
              <SelectTrigger className="h-8 text-xs pointer-events-none">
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
          <div className="w-full h-full flex flex-col justify-center gap-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-medium text-foreground/80 truncate">{labelText}</span>
              {valPrev.badgeToken && (
                <span className="text-[9px] font-mono text-sky-400 truncate">{valPrev.badgeToken}</span>
              )}
            </div>
            <div className="h-8 px-2.5 rounded-md border border-input bg-input/20 flex items-center justify-between text-xs text-muted-foreground pointer-events-none">
              <span className="truncate">{placeholder}</span>
              <ChevronsUpDown className="w-3.5 h-3.5 opacity-60 shrink-0" />
            </div>
          </div>
        );
      }
      case "radio-group": {
        const valPrev = resolvePreviewBinding(source, "value", "");
        return (
          <div className="w-full h-full flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-medium text-foreground/80 truncate">{labelText}</span>
              {valPrev.badgeToken && (
                <span className="text-[9px] font-mono text-sky-400">{valPrev.badgeToken}</span>
              )}
            </div>
            <RadioGroup value={defaultOptions[0]?.value} className="gap-1.5 pointer-events-none">
              {defaultOptions.map((opt) => (
                <div key={opt.id} className="flex items-center gap-2 text-xs">
                  <RadioGroupItem value={opt.value} id={`${binding.id}-${opt.id}`} />
                  <span className="truncate">{opt.label}</span>
                </div>
              ))}
            </RadioGroup>
          </div>
        );
      }
      case "switch": {
        const checkedPrev = resolvePreviewBinding(source, "checked", "");
        const isChecked = resolvePreviewBool(source, "checked", true);
        return (
          <div className="w-full h-full flex items-center justify-between gap-2 px-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Switch checked={isChecked} className="pointer-events-none" />
              <span className="truncate font-medium">{labelText}</span>
            </div>
            {checkedPrev.badgeToken && (
              <span className="text-[9px] font-mono text-sky-400 shrink-0">{checkedPrev.badgeToken}</span>
            )}
          </div>
        );
      }
      case "checkbox": {
        const checkedPrev = resolvePreviewBinding(source, "checked", "");
        const isChecked = resolvePreviewBool(source, "checked", true);
        return (
          <div className="w-full h-full flex items-center justify-between gap-2 px-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Checkbox checked={isChecked} className="pointer-events-none" />
              <span className="truncate font-medium">{labelText}</span>
            </div>
            {checkedPrev.badgeToken && (
              <span className="text-[9px] font-mono text-sky-400 shrink-0">{checkedPrev.badgeToken}</span>
            )}
          </div>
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
              <span className="text-[11px] font-medium truncate">{labelText}</span>
              <span className="text-[9px] font-mono text-sky-400">
                {valPrev.badgeToken || `${curVal}`}
              </span>
            </div>
            <Slider defaultValue={[curVal]} min={min} max={max} className="pointer-events-none" />
          </div>
        );
      }
      case "toggle": {
        const isPressed = resolvePreviewBool(source, "pressed", false);
        return (
          <Toggle
            pressed={isPressed}
            variant={(binding.variant as "default" | "outline") || "outline"}
            className="pointer-events-none"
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
          <ToggleGroup type="multiple" variant={(binding.variant as "default" | "outline") || "outline"} className="pointer-events-none">
            {defaultOptions.map((opt) => (
              <ToggleGroupItem key={opt.id} value={opt.value}>
                {opt.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        ) : (
          <ToggleGroup type="single" defaultValue={defaultOptions[0]?.value} variant={(binding.variant as "default" | "outline") || "outline"} className="pointer-events-none">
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
        const weekdays = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
        return (
          <div className="w-fit rounded-md border bg-card p-3 pointer-events-none space-y-2">
            <div className="flex items-center justify-between text-xs font-medium">
              <span>{labelText || "Calendar"}</span>
              {valPrev.badgeToken && (
                <span className="text-[9px] font-mono text-sky-400">{valPrev.badgeToken}</span>
              )}
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-muted-foreground">
              {weekdays.map((d) => (
                <span key={d} className="w-6">{d}</span>
              ))}
              {Array.from({ length: 14 }).map((_, i) => (
                <span
                  key={i}
                  className={
                    i === 8
                      ? "w-6 h-6 rounded-md bg-primary text-primary-foreground flex items-center justify-center font-medium"
                      : "w-6 h-6 flex items-center justify-center text-foreground/80"
                  }
                >
                  {i + 1}
                </span>
              ))}
            </div>
          </div>
        );
      }
      case "field": {
        const desc = resolvePreviewBinding(source, "description", "").text;
        const err = resolvePreviewBinding(source, "error", "").text;
        const orient = resolvePreviewBinding(source, "orientation", "vertical").text as "vertical" | "horizontal";
        return (
          <Field orientation={orient} className="w-full">
            <FieldLabel>{labelText}</FieldLabel>
            {renderSlotOrFallback(
              "control",
              <Input readOnly placeholder="Field control..." className="h-8 text-xs pointer-events-none" />,
            )}
            {desc && <FieldDescription>{desc}</FieldDescription>}
            {err && <FieldError>{err}</FieldError>}
          </Field>
        );
      }
      case "badge":
        return (
          <div className="w-full h-full flex items-center">
            <Badge variant={(binding.variant as "default" | "secondary" | "outline" | "destructive") || "secondary"}>
              {labelText}
            </Badge>
          </div>
        );
      case "text":
        return (
          <div className="w-full h-full flex items-center font-medium px-1">
            {resolvePreviewBinding(source, "text", labelText).text}
          </div>
        );
      case "alert": {
        const title = resolvePreviewBinding(source, "title", labelText).text;
        const desc = resolvePreviewBinding(source, "description", "Status notification banner").text;
        return (
          <Alert
            variant={binding.variant === "destructive" ? "destructive" : "default"}
            className="w-full h-full py-2 px-3 overflow-hidden"
          >
            <AlertTitle className="text-xs font-semibold">{title}</AlertTitle>
            <AlertDescription className="text-[11px] truncate">{desc}</AlertDescription>
          </Alert>
        );
      }
      case "avatar": {
        const src = resolvePreviewBinding(source, "src", "").text;
        const fallback = resolvePreviewBinding(source, "fallback", labelText.slice(0, 2).toUpperCase()).text;
        return (
          <div className="w-full h-full flex items-center justify-center">
            <Avatar className="h-9 w-9">
              {src && !src.startsWith("{") && <AvatarImage src={src} alt={labelText} />}
              <AvatarFallback>{fallback}</AvatarFallback>
            </Avatar>
          </div>
        );
      }
      case "progress": {
        const valPrev = resolvePreviewBinding(source, "value", "65");
        const numVal = resolvePreviewNum(source, "value", 65);
        const showPct = resolvePreviewBool(source, "showPercent", true);
        return (
          <div className="w-full h-full flex flex-col justify-center gap-1.5 px-1">
            <div className="flex justify-between text-[11px]">
              <span className="font-medium truncate">{labelText}</span>
              {showPct && (
                <span className="text-muted-foreground font-mono">
                  {valPrev.badgeToken || `${numVal}%`}
                </span>
              )}
            </div>
            <Progress value={Math.max(0, Math.min(100, numVal))} />
          </div>
        );
      }
      case "skeleton": {
        const shape = resolvePreviewBinding(source, "shape", "rect").text;
        if (shape === "circle") return <Skeleton className="size-10 rounded-full" />;
        if (shape === "line") return <Skeleton className="w-full h-4 rounded" />;
        return <Skeleton className="w-full min-h-[36px] h-full rounded-md" />;
      }
      case "spinner":
        return (
          <div className="inline-flex items-center gap-2 text-xs text-muted-foreground px-1">
            <Spinner />
            {labelText && <span>{labelText}</span>}
          </div>
        );
      case "kbd":
        return <Kbd>{labelText || "⌘ K"}</Kbd>;
      case "empty": {
        const title = resolvePreviewBinding(source, "title", "No items yet").text;
        const desc = resolvePreviewBinding(source, "description", "Create your first item to get started.").text;
        return (
          <Empty className="border bg-card/50 p-4">
            <EmptyHeader>
              <EmptyTitle>{title}</EmptyTitle>
              <EmptyDescription>{desc}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              {renderSlotOrFallback(
                "actions",
                <span className="text-[10px] text-muted-foreground">Drop action button into Actions slot</span>,
              )}
            </EmptyContent>
          </Empty>
        );
      }
      case "separator": {
        const orient = resolvePreviewBinding(source, "orientation", "horizontal").text as "horizontal" | "vertical";
        return (
          <div className="w-full h-full flex items-center justify-center">
            <Separator orientation={orient} />
          </div>
        );
      }
      case "aspect-ratio": {
        const ratioStr = resolvePreviewBinding(source, "ratio", "16/9").text;
        const [w, h] = ratioStr.split("/").map(Number);
        const ratioNum = w && h ? w / h : 16 / 9;
        return (
          <AspectRatio ratio={ratioNum} className="rounded-md border border-dashed bg-muted/20 overflow-hidden p-2">
            {renderSlotOrFallback(
              "content",
              <div className="w-full h-full flex items-center justify-center text-xs text-muted-foreground">
                {ratioStr} Container
              </div>,
            )}
          </AspectRatio>
        );
      }
      case "card":
      case "form": {
        const title = resolvePreviewBinding(source, "title", labelText).text;
        const desc = resolvePreviewBinding(source, "description", binding.description || "").text;
        const hasFooterSlot = Boolean(slots?.footer && slots.footer.children.length > 0);
        return (
          <Card className="w-full h-full overflow-visible flex flex-col">
            <CardHeader className="py-2.5 px-3 pb-1.5 shrink-0">
              <CardTitle className="text-sm font-semibold truncate">{title}</CardTitle>
              {desc && <CardDescription className="text-[11px] truncate">{desc}</CardDescription>}
            </CardHeader>
            <CardContent className="p-3 pt-1 flex-1 flex flex-col gap-2">
              {slots?.content ? (
                renderSlotOrFallback("content", null)
              ) : binding.elements && binding.elements.length > 0 ? (
                binding.elements.map((el) => renderInnerElement(el))
              ) : (
                <div className="text-[11px] text-muted-foreground border border-dashed rounded p-2 text-center">
                  {binding.valueStateName ? `{${binding.valueStateName}}` : "Card / Form Content Slot"}
                </div>
              )}
            </CardContent>
            {(hasFooterSlot || slots?.footer) && (
              <CardFooter className="px-3 py-2 border-t border-border/50">
                {renderSlotOrFallback("footer", null)}
              </CardFooter>
            )}
          </Card>
        );
      }
      case "div":
      case "container":
        return (
          <div className="w-full h-full rounded-md border border-dashed border-border/80 bg-muted/20 p-2 flex flex-col gap-1.5 overflow-hidden">
            <span className="text-[10px] font-mono text-muted-foreground uppercase">{labelText}</span>
            <div className="flex-1 flex flex-col gap-1.5">
              {(binding.elements || []).map((el) => renderInnerElement(el))}
            </div>
          </div>
        );
      case "table": {
        const rowsPrev = resolvePreviewBinding(source, "rows", "");
        const cols = collection?.columns && collection.columns.length > 0
          ? collection.columns
          : [
            { id: "c1", header: labelText, accessorPath: "name", cellKind: "text" as const },
            { id: "c2", header: "Status", accessorPath: "status", cellKind: "badge" as const },
            { id: "c3", header: "Updated", accessorPath: "updatedAt", cellKind: "text" as const },
          ];
        return (
          <div className="w-full h-full rounded-md border bg-card overflow-hidden flex flex-col">
            {rowsPrev.badgeToken && (
              <div className="px-2.5 py-1 border-b bg-muted/30 flex items-center justify-between text-[10px] font-mono text-sky-400">
                <span>rows ← {rowsPrev.badgeToken}</span>
                <span>{cols.length} cols</span>
              </div>
            )}
            <Table>
              <TableHeader>
                <TableRow>
                  {cols.map((col) => (
                    <TableHead key={col.id} className="h-8 text-xs">
                      {col.header}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {[0, 1].map((rowIdx) => (
                  <TableRow key={rowIdx}>
                    {cols.map((col) => (
                      <TableCell key={col.id} className="py-2 text-xs">
                        {col.cellKind === "badge" ? (
                          <Badge variant="secondary" className="text-[10px]">
                            {`{${col.accessorPath}}`}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground font-mono text-[11px]">
                            {`{${col.accessorPath}}`}
                          </span>
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        );
      }
      case "tabs": {
        const items = binding.expandableConfig?.items || [
          { id: "tab-1", label: "Overview", content: "Overview panel" },
          { id: "tab-2", label: "Details", content: "Details panel" },
        ];
        const defaultTab = binding.expandableConfig?.defaultActiveTabId || items[0]?.id || "tab-1";
        return (
          <Tabs defaultValue={defaultTab} className="w-full h-full flex flex-col p-2 rounded-md border bg-card">
            <TabsList className="w-fit shrink-0">
              {items.map((t) => (
                <TabsTrigger key={t.id} value={t.id} className="text-xs">
                  {t.label}
                </TabsTrigger>
              ))}
            </TabsList>
            {items.map((t) => (
              <TabsContent
                key={t.id}
                value={t.id}
                className="flex-1 rounded border border-dashed p-2 text-xs text-muted-foreground overflow-visible"
              >
                {slots?.[t.id]
                  ? renderSlotOrFallback(t.id, t.content || `${t.label} tab content`)
                  : t.elements && t.elements.length > 0
                    ? (
                      <div className="flex flex-col gap-1.5">
                        {t.elements.map((el) => renderInnerElement(el))}
                      </div>
                    )
                    : (t.content || `${t.label} tab content`)}
              </TabsContent>
            ))}
          </Tabs>
        );
      }
      case "accordion": {
        const items = binding.expandableConfig?.items || [
          { id: "acc-1", label: "Section 1", content: "Expandable content 1" },
          { id: "acc-2", label: "Section 2", content: "Expandable content 2" },
        ];
        return (
          <Accordion type="single" collapsible defaultValue={items[0]?.id} className="w-full h-full bg-card px-2 overflow-visible">
            {items.map((item) => (
              <AccordionItem key={item.id} value={item.id}>
                <AccordionTrigger className="text-xs py-2">{item.label}</AccordionTrigger>
                <AccordionContent className="text-xs text-muted-foreground">
                  {slots?.[item.id]
                    ? renderSlotOrFallback(item.id, item.content || "Accordion body")
                    : (item.content || "Accordion body")}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        );
      }
      case "collapsible":
        return (
          <Collapsible defaultOpen className="w-full rounded-md border bg-card p-2">
            <CollapsibleTrigger className="w-full flex items-center justify-between text-xs font-medium py-1">
              <span>{labelText}</span>
              <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-2">
              {renderSlotOrFallback(
                "content",
                <div className="text-xs text-muted-foreground border border-dashed rounded p-2">
                  Collapsible Content Slot
                </div>,
              )}
            </CollapsibleContent>
          </Collapsible>
        );
      case "scroll-area":
        return (
          <ScrollArea className="w-full h-44 rounded-md border bg-card p-2">
            {renderSlotOrFallback(
              "content",
              <div className="text-xs text-muted-foreground p-2">Scrollable Content Slot</div>,
            )}
          </ScrollArea>
        );
      case "breadcrumb":
        return (
          <Breadcrumb>
            <BreadcrumbList>
              {defaultOptions.map((opt, idx) => (
                <React.Fragment key={opt.id}>
                  <BreadcrumbItem>
                    {idx === defaultOptions.length - 1 ? (
                      <BreadcrumbPage>{opt.label}</BreadcrumbPage>
                    ) : (
                      <BreadcrumbLink href={opt.href || "#"}>{opt.label}</BreadcrumbLink>
                    )}
                  </BreadcrumbItem>
                  {idx < defaultOptions.length - 1 && <BreadcrumbSeparator />}
                </React.Fragment>
              ))}
            </BreadcrumbList>
          </Breadcrumb>
        );
      case "pagination": {
        const curPage = resolvePreviewNum(source, "page", 1);
        return (
          <Pagination className="pointer-events-none">
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious href="#" />
              </PaginationItem>
              {[1, 2, 3].map((p) => (
                <PaginationItem key={p}>
                  <PaginationLink href="#" isActive={p === curPage}>
                    {p}
                  </PaginationLink>
                </PaginationItem>
              ))}
              <PaginationItem>
                <PaginationNext href="#" />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        );
      }
      case "tooltip": {
        const trig = resolvePreviewBinding(source, "triggerLabel", labelText).text;
        const tip = resolvePreviewBinding(source, "description", "Tooltip text").text;
        return (
          <div className="inline-flex items-center gap-1.5">
            <Button variant={(binding.variant as "outline" | "default" | "ghost") || "outline"} size="sm" className="pointer-events-none">
              {trig}
            </Button>
          </div>
        );
      }
      case "dialog":
      case "alert-dialog":
      case "sheet":
      case "drawer":
      case "popover":
      case "hover-card":
      case "dropdown-menu": {
        const trig = resolvePreviewBinding(source, "triggerLabel", labelText).text;
        const overlayTitle =
          source.overlayConfig?.title || binding.label || binding.name || binding.componentType;
        const overlayDescription = source.overlayConfig?.description;
        const hasOverlayChildren = Boolean(slots?.overlay?.children.length);
        const triggerBtn = (
          <Button
            variant={
              (binding.variant as
                | "default"
                | "outline"
                | "secondary"
                | "destructive"
                | "ghost") || "outline"
            }
            size="sm"
            className={cn(
              "w-full h-full text-xs",
              buttonJustifyClass,
              !devicePreview && "pointer-events-none",
            )}
            onClick={devicePreview ? (e) => e.stopPropagation() : undefined}
          >
            <span className="truncate">{trig}</span>
          </Button>
        );

        if (!devicePreview) {
          return <div className="w-full h-full flex items-center gap-1.5">{triggerBtn}</div>;
        }

        const overlayBody = hasOverlayChildren ? (
          renderSlotOrFallback("overlay", null)
        ) : (
          <div className="text-xs text-muted-foreground">
            {overlayDescription ||
              (binding.componentType === "popover"
                ? "Description text here."
                : "Configure this overlay in the Studio sub-artboard.")}
          </div>
        );

        if (binding.componentType === "popover") {
          const overlayChildren = slots?.overlay?.children || [];
          const hasCustomPopoverContent = overlayChildren.some(
            (c) => c.nodeType === "component" && c.componentType === "popover-content",
          );
          const hasCustomPopoverHeader = overlayChildren.some(
            (c) =>
              c.nodeType === "component" &&
              (c.componentType === "popover-header" ||
                c.componentType === "popover-title" ||
                c.componentType === "popover-description"),
          );

          return (
            <Popover>
              <PopoverTrigger asChild>{triggerBtn}</PopoverTrigger>
              <PopoverContent
                className={cn(
                  previewTheme?.darkPreview
                    ? "dark bg-popover text-popover-foreground"
                    : previewTheme
                      ? "bg-white text-zinc-900"
                      : undefined,
                )}
                style={
                  previewTheme && !previewTheme.darkPreview
                    ? LIGHT_PREVIEW_CSS_VARS
                    : undefined
                }
              >
                <StudioPopoverContext.Provider value={true}>
                  {hasCustomPopoverContent ? (
                    renderSlotOrFallback("overlay", null)
                  ) : (
                    <>
                      {!hasCustomPopoverHeader && (overlayTitle || overlayDescription) && (
                        <PopoverHeader>
                          {overlayTitle && <PopoverTitle>{overlayTitle}</PopoverTitle>}
                          {overlayDescription && (
                            <PopoverDescription>{overlayDescription}</PopoverDescription>
                          )}
                        </PopoverHeader>
                      )}
                      {hasOverlayChildren
                        ? renderSlotOrFallback("overlay", null)
                        : !overlayTitle && !overlayDescription
                          ? overlayBody
                          : null}
                    </>
                  )}
                </StudioPopoverContext.Provider>
              </PopoverContent>
            </Popover>
          );
        }

        if (binding.componentType === "dropdown-menu") {
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>{triggerBtn}</DropdownMenuTrigger>
              <DropdownMenuContent>
                {overlayTitle && (
                  <>
                    <DropdownMenuLabel>{overlayTitle}</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                  </>
                )}
                {hasOverlayChildren ? (
                  renderSlotOrFallback("overlay", null)
                ) : (
                  <>
                    <DropdownMenuItem>Profile</DropdownMenuItem>
                    <DropdownMenuItem>Settings</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive">Log out</DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        }

        if (binding.componentType === "hover-card") {
          return (
            <HoverCard>
              <HoverCardTrigger asChild>{triggerBtn}</HoverCardTrigger>
              <HoverCardContent className="space-y-1.5">
                {overlayTitle && <div className="text-sm font-medium">{overlayTitle}</div>}
                {overlayBody}
              </HoverCardContent>
            </HoverCard>
          );
        }

        if (binding.componentType === "alert-dialog") {
          return (
            <AlertDialog>
              <AlertDialogTrigger asChild>{triggerBtn}</AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{overlayTitle}</AlertDialogTitle>
                  {overlayDescription && (
                    <AlertDialogDescription>{overlayDescription}</AlertDialogDescription>
                  )}
                </AlertDialogHeader>
                {hasOverlayChildren && renderSlotOrFallback("overlay", null)}
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction>Continue</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          );
        }

        if (binding.componentType === "sheet") {
          return (
            <Sheet>
              <SheetTrigger asChild>{triggerBtn}</SheetTrigger>
              <SheetContent>
                <SheetHeader>
                  <SheetTitle>{overlayTitle}</SheetTitle>
                  {overlayDescription && (
                    <SheetDescription>{overlayDescription}</SheetDescription>
                  )}
                </SheetHeader>
                <div className="px-4 pb-4">{overlayBody}</div>
              </SheetContent>
            </Sheet>
          );
        }

        if (binding.componentType === "drawer") {
          return (
            <Sheet>
              <SheetTrigger asChild>{triggerBtn}</SheetTrigger>
              <SheetContent side="bottom" className="rounded-t-xl">
                <div className="mx-auto mt-2 h-1.5 w-12 rounded-full bg-muted" />
                <SheetHeader>
                  <SheetTitle>{overlayTitle}</SheetTitle>
                  {overlayDescription && (
                    <SheetDescription>{overlayDescription}</SheetDescription>
                  )}
                </SheetHeader>
                <div className="px-4 pb-6">{overlayBody}</div>
              </SheetContent>
            </Sheet>
          );
        }

        return (
          <Dialog>
            <DialogTrigger asChild>{triggerBtn}</DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{overlayTitle}</DialogTitle>
                {overlayDescription && (
                  <DialogDescription>{overlayDescription}</DialogDescription>
                )}
              </DialogHeader>
              {overlayBody}
            </DialogContent>
          </Dialog>
        );
      }
      case "popover-trigger": {
        const trigBtn = (
          <Button
            variant={
              (binding.variant as
                | "default"
                | "outline"
                | "secondary"
                | "destructive"
                | "ghost") || "outline"
            }
            size="sm"
            data-slot="popover-trigger"
            className={cn(
              "w-full h-full text-xs",
              buttonJustifyClass,
              !devicePreview && "pointer-events-none",
            )}
            onClick={devicePreview ? (e) => e.stopPropagation() : undefined}
          >
            <span className="truncate">{labelText || "Open Popover"}</span>
          </Button>
        );
        return inPopoverContext && devicePreview ? (
          <PopoverTrigger asChild>{trigBtn}</PopoverTrigger>
        ) : (
          trigBtn
        );
      }
      case "popover-content": {
        const body = slots?.content ? (
          renderSlotOrFallback("content", null)
        ) : (
          <div className="text-xs text-muted-foreground border border-dashed rounded p-2 text-center">
            Drop Popover Header, Title, Description, or content here
          </div>
        );
        if (inPopoverContext) {
          return <div className="flex flex-col gap-4">{body}</div>;
        }
        return (
          <div
            data-slot="popover-content"
            className="bg-popover text-popover-foreground ring-foreground/10 flex flex-col gap-4 rounded-lg p-2.5 text-xs shadow-md ring-1 w-full"
          >
            {body}
          </div>
        );
      }
      case "popover-header": {
        const hasHeaderChildren = Boolean(slots?.content?.children.length);
        const hdrTitle = resolvePreviewBinding(source, "title", "").text;
        const hdrDesc = resolvePreviewBinding(source, "description", "").text;
        return (
          <PopoverHeader>
            {hasHeaderChildren ? (
              renderSlotOrFallback("content", null)
            ) : (
              <>
                <PopoverTitle>{hdrTitle || labelText || "Title"}</PopoverTitle>
                {hdrDesc && <PopoverDescription>{hdrDesc}</PopoverDescription>}
              </>
            )}
          </PopoverHeader>
        );
      }
      case "popover-title": {
        const titleText = resolvePreviewBinding(source, "text", labelText || "Title").text;
        return <PopoverTitle>{titleText}</PopoverTitle>;
      }
      case "popover-description": {
        const descText = resolvePreviewBinding(
          source,
          "text",
          labelText || "Description text here.",
        ).text;
        return <PopoverDescription>{descText}</PopoverDescription>;
      }
      case "topbar": {
        const pm = binding.propMappings || {};
        const title = resolvePreviewBinding(source, "topbarTitle", pm.topbarTitle || labelText || "App Header").text;
        const navItems = resolveTopbarDisplayItems(binding);
        const showAuth = resolvePreviewBool(source, "showAuthButtons", pm.showAuthButtons ?? true);
        const signInText = pm.signInText || "Sign In";
        const registerText = pm.registerText || "Register";
        return (
          <div className="w-full h-full rounded-md border bg-card px-3 py-2 flex items-center justify-between gap-3 overflow-hidden">
            <div className="flex items-center gap-2 text-xs font-semibold shrink-0">
              <PanelTop className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span className="truncate">{title}</span>
              {pm.topbarNavMode === "dynamic" && (
                <Badge variant="outline" className="text-[9px] px-1 py-0">
                  Dynamic
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-3 overflow-x-auto min-w-0">
              {navItems.map((item, idx) => (
                <span
                  key={item.id || idx}
                  className="text-[11px] text-muted-foreground font-medium whitespace-nowrap"
                >
                  {item.name}
                </span>
              ))}
            </div>
            {showAuth && (
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="px-2 py-0.5 rounded border text-[10px] text-muted-foreground">
                  {signInText}
                </span>
                <span className="px-2 py-0.5 rounded bg-primary text-primary-foreground text-[10px] font-medium">
                  {registerText}
                </span>
              </div>
            )}
          </div>
        );
      }
      case "sidebar": {
        return (
          <StudioSidebarPreview
            binding={binding}
            studioNode={studioNode}
            fillContainerWidth={fillSidebarWidth}
            disableWidthTransition={disableSidebarWidthTransition}
            readOnly={readOnly}
            devicePreview={devicePreview}
            renderSlotFrame={renderSlotFrame}
          />
        );
      }
      case "sidebar-group": {
        const pm = source.propMappings || {};
        const groupLabel = resolvePreviewBinding(
          source,
          "sidebarGroupLabel",
          pm.sidebarGroupLabel || labelText || "Group",
        ).text;
        return (
          <SidebarGroup className="p-1">
            {groupLabel && (
              <SidebarGroupLabel className="justify-between gap-1 px-1.5 h-6 text-[11px]">
                <span className="truncate">{groupLabel}</span>
              </SidebarGroupLabel>
            )}
            <SidebarGroupContent>
              {slots?.content ? (
                renderSlotOrFallback("content", null)
              ) : (
                <div className="px-2 py-1.5 rounded border border-dashed border-sidebar-border text-[10px] text-sidebar-foreground/60 text-center">
                  Drop items, text, or inputs here
                </div>
              )}
            </SidebarGroupContent>
          </SidebarGroup>
        );
      }
      case "sidebar-item": {
        const pm = source.propMappings || {};
        const itemLabel = resolvePreviewBinding(
          source,
          "label",
          labelText || "Menu Item",
        ).text;
        const itemBadge = resolvePreviewBinding(
          source,
          "sidebarItemBadge",
          pm.sidebarItemBadge || "",
        ).text;
        const itemActive = resolvePreviewBool(
          source,
          "sidebarItemActive",
          pm.sidebarItemActive ?? false,
        );
        const ItemIcon = resolveSidebarLucideIcon(pm.sidebarItemIcon, 0);
        return (
          <SidebarMenu>
            <SidebarMenuItem>
              <SafeSidebarMenuButton isActive={itemActive} tooltip={itemLabel}>
                <ItemIcon className="size-4 shrink-0" />
                <span className="truncate">{itemLabel}</span>
              </SafeSidebarMenuButton>
              {itemBadge && <SidebarMenuBadge>{itemBadge}</SidebarMenuBadge>}
            </SidebarMenuItem>
          </SidebarMenu>
        );
      }
      case "sidebar-trigger": {
        return <StudioSidebarTriggerBrick label={labelText} />;
      }
      case "chat":
        return (
          <div className="w-full h-full rounded-lg border bg-card p-3 flex flex-col justify-between overflow-hidden">
            <div className="flex items-center gap-2 border-b pb-2">
              <MessageSquare className="w-4 h-4 text-primary" />
              <span className="text-xs font-semibold">
                {resolvePreviewBinding(source, "chatTitle", binding.propMappings?.chatTitle || labelText).text}
              </span>
            </div>
            <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground">
              {resolvePreviewBinding(source, "chatEmptyTitle", binding.propMappings?.chatEmptyTitle || "AI Chat Thread").text}
            </div>
            <Input
              readOnly
              placeholder={resolvePreviewBinding(source, "chatPlaceholder", binding.propMappings?.chatPlaceholder || "Type a message...").text}
              className="h-8 text-xs pointer-events-none"
            />
          </div>
        );
      default:
        return (
          <div className="w-full h-full rounded border bg-card px-3 py-2 flex items-center text-xs font-medium">
            {labelText}
          </div>
        );
    }
  };

  if (hasMotion) {
    return (
      <motion.div
        key={`${binding.id}-${motionReplayKey}`}
        className="w-full h-full min-w-0 min-h-0 overflow-visible"
        style={inlineStyle}
        {...motionProps}
      >
        {renderBody()}
      </motion.div>
    );
  }

  return (
    <div className="w-full h-full min-w-0 min-h-0 overflow-visible" style={inlineStyle}>
      {renderBody()}
    </div>
  );
}
