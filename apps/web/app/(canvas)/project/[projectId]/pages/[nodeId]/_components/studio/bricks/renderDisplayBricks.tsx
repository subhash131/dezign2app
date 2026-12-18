"use client";

import React, { useState } from "react";
import type { SeparatorOrientation } from "@workspace/canvas";
import { Badge } from "@workspace/ui/components/badge";
import { Input } from "@workspace/ui/components/input";
import { Progress } from "@workspace/ui/components/progress";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@workspace/ui/components/alert";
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
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@workspace/ui/components/resizable";
import { AspectRatio } from "@workspace/ui/components/aspect-ratio";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemGroup,
  ItemHeader,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
} from "@workspace/ui/components/item";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
  type AttachmentOrientation,
  type AttachmentSize,
  type AttachmentState,
} from "@workspace/ui/components/attachment";
import { ScrollArea } from "@workspace/ui/components/scroll-area";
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
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@workspace/ui/components/input-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { ArrowUp, ChevronDown, MessageSquare, Sparkles } from "lucide-react";
import { StudioLucideIcon } from "../studioIcons";
import { cn } from "@workspace/ui/lib/utils";
import {
  resolvePreviewBinding,
  resolvePreviewBool,
  resolvePreviewNum,
} from "../studioBindingPreview";
import {
  StudioBrickRenderContext,
  styleConfigToReactStyle,
} from "./brickRendererTypes";
import { InlineBrickText } from "./InlineBrickText";

function InteractiveModelSelector({
  placeholder,
  defaultModel,
  defaultEffort,
  disabled,
  devicePreview,
}: {
  placeholder: string;
  defaultModel: string;
  defaultEffort: "low" | "medium" | "high";
  disabled: boolean;
  devicePreview: boolean;
}) {
  const [model, setModel] = useState(defaultModel);
  const [effort, setEffort] = useState<"low" | "medium" | "high">(defaultEffort);
  const [prompt, setPrompt] = useState("");

  const modelLabels: Record<string, string> = {
    "gpt-5": "GPT-5",
    "gpt-5-mini": "GPT-5 mini",
    "claude-sonnet-4-5": "Claude Sonnet 4.5",
    "claude-haiku-4-5": "Claude Haiku 4.5",
  };
  const effortLabels: Record<string, string> = {
    low: "Low",
    medium: "Medium",
    high: "High",
  };

  return (
    <InputGroup
      data-slot="model-selector"
      className={cn("w-full", !devicePreview && "pointer-events-none")}
    >
      <InputGroupTextarea
        placeholder={placeholder}
        readOnly={!devicePreview}
        disabled={disabled}
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        className="text-xs min-h-14"
      />
      <InputGroupAddon align="block-end">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <InputGroupButton size="sm" disabled={!devicePreview || disabled}>
              {modelLabels[model] ?? model}
              <ChevronDown className="size-3.5" />
            </InputGroupButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup value={model} onValueChange={setModel}>
              <DropdownMenuGroup>
                <DropdownMenuLabel>OpenAI</DropdownMenuLabel>
                <DropdownMenuRadioItem value="gpt-5">GPT-5</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="gpt-5-mini">GPT-5 mini</DropdownMenuRadioItem>
              </DropdownMenuGroup>
              <DropdownMenuGroup>
                <DropdownMenuLabel>Anthropic</DropdownMenuLabel>
                <DropdownMenuRadioItem value="claude-sonnet-4-5">
                  Claude Sonnet 4.5
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="claude-haiku-4-5">
                  Claude Haiku 4.5
                </DropdownMenuRadioItem>
              </DropdownMenuGroup>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <InputGroupButton size="sm" disabled={!devicePreview || disabled}>
              {effortLabels[effort] ?? effort}
              <ChevronDown className="size-3.5" />
            </InputGroupButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup
              value={effort}
              onValueChange={(val) => {
                if (val === "low" || val === "medium" || val === "high") {
                  setEffort(val);
                }
              }}
            >
              <DropdownMenuRadioItem value="low">Low</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="medium">Medium</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="high">High</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <InputGroupButton
          type="button"
          variant="default"
          disabled={!devicePreview || disabled}
          className="ml-auto"
          aria-label="Send prompt"
        >
          <ArrowUp className="size-3.5" />
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  );
}

function InteractivePagination({
  initialPage,
  devicePreview,
}: {
  initialPage: number;
  devicePreview: boolean;
}) {
  const [page, setPage] = useState(Math.max(1, Math.min(3, initialPage)));
  const activePage = devicePreview ? page : initialPage;

  return (
    <Pagination className={cn(!devicePreview && "pointer-events-none")}>
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious
            href="#"
            onClick={(e) => {
              e.preventDefault();
              if (devicePreview) setPage((p) => Math.max(1, p - 1));
            }}
          />
        </PaginationItem>
        {[1, 2, 3].map((p) => (
          <PaginationItem key={p}>
            <PaginationLink
              href="#"
              isActive={p === activePage}
              onClick={(e) => {
                e.preventDefault();
                if (devicePreview) setPage(p);
              }}
            >
              {p}
            </PaginationLink>
          </PaginationItem>
        ))}
        <PaginationItem>
          <PaginationNext
            href="#"
            onClick={(e) => {
              e.preventDefault();
              if (devicePreview) setPage((p) => Math.min(3, p + 1));
            }}
          />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  );
}

function InteractiveChatBrick({
  title,
  emptyTitle,
  placeholder,
  devicePreview,
}: {
  title: string;
  emptyTitle: string;
  placeholder: string;
  devicePreview: boolean;
}) {
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<string[]>([]);

  return (
    <div className="w-full h-full rounded-lg border bg-card p-3 flex flex-col justify-between overflow-hidden gap-2">
      <div className="flex items-center gap-2 border-b pb-2 shrink-0">
        <MessageSquare className="w-4 h-4 text-primary" />
        <span className="text-xs font-semibold">{title}</span>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-1.5 justify-center">
        {messages.length === 0 ? (
          <div className="flex items-center justify-center text-xs text-muted-foreground">
            {emptyTitle}
          </div>
        ) : (
          messages.map((msg, idx) => (
            <div
              key={idx}
              className="self-end max-w-[85%] rounded-lg bg-primary text-primary-foreground px-2.5 py-1 text-xs"
            >
              {msg}
            </div>
          ))
        )}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = draft.trim();
          if (!devicePreview || !trimmed) return;
          setMessages((prev) => [...prev, trimmed]);
          setDraft("");
        }}
      >
        <Input
          readOnly={!devicePreview}
          value={devicePreview ? draft : ""}
          onChange={devicePreview ? (e) => setDraft(e.target.value) : undefined}
          placeholder={placeholder}
          className={cn("h-8 text-xs", !devicePreview && "pointer-events-none")}
        />
      </form>
    </div>
  );
}

/**
 * Renders display, data, container, and custom Studio bricks.
 */
export function renderDisplayBrick(ctx: StudioBrickRenderContext): React.ReactNode {
  const {
    binding,
    studioNode,
    source,
    labelText,
    devicePreview,
    slots,
    collection,
    defaultOptions,
    customComponents,
    renderSlotOrFallback,
    renderInnerElement,
    onNavigateRoute,
  } = ctx;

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
            {!devicePreview && (
              <Badge variant="outline" className="text-[9px] px-1.5 py-0">
                {custom.mode === "code" ? "TSX Custom" : "Prefab"}
              </Badge>
            )}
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

  switch (binding.componentType) {
    case "badge": {
      const iconName = resolvePreviewBinding(
        source,
        "icon",
        binding.propMappings?.icon || "",
      ).text.trim();
      const iconPos = resolvePreviewBinding(
        source,
        "iconPosition",
        binding.propMappings?.iconPosition || "left",
      ).text;
      const showSpinner = resolvePreviewBool(source, "loading", false);
      const variantRaw = binding.variant;
      const variant: "default" | "secondary" | "destructive" | "outline" | "ghost" | "link" =
        variantRaw === "secondary" ||
        variantRaw === "destructive" ||
        variantRaw === "outline" ||
        variantRaw === "ghost" ||
        variantRaw === "link"
          ? variantRaw
          : "default";
      const startAdornment = showSpinner ? (
        <Spinner data-icon="inline-start" />
      ) : iconName && iconPos !== "right" ? (
        <span data-icon="inline-start" className="inline-flex items-center">
          <StudioLucideIcon name={iconName} className="size-3 shrink-0" />
        </span>
      ) : null;
      const endAdornment =
        !showSpinner && iconName && iconPos === "right" ? (
          <span data-icon="inline-end" className="inline-flex items-center">
            <StudioLucideIcon name={iconName} className="size-3 shrink-0" />
          </span>
        ) : null;
      return (
        <Badge variant={variant}>
          {startAdornment}
          <span>{labelText}</span>
          {endAdornment}
        </Badge>
      );
    }
    case "icon": {
      const iconName = resolvePreviewBinding(source, "icon", labelText || "Sparkles").text;
      const iconSize = resolvePreviewNum(source, "iconSize", 20);
      const strokeWidth = resolvePreviewNum(source, "iconStrokeWidth", 2);
      return (
        <div className="w-full h-full flex items-center justify-center">
          <StudioLucideIcon
            name={iconName}
            fallbackIcon={Sparkles}
            size={iconSize}
            strokeWidth={strokeWidth}
            className="shrink-0"
          />
        </div>
      );
    }
    case "text":
      if (ctx.overlayKind === "dropdown-menu") {
        return (
          <div
            data-slot="dropdown-menu-label"
            className="w-full text-muted-foreground px-2 py-1.5 text-xs font-medium select-none"
          >
            {resolvePreviewBinding(source, "text", labelText).text}
          </div>
        );
      }
      return (
        <div
          className={cn(
            "w-full h-full flex items-center",
            binding.style?.fontWeight === "normal" ? "font-normal" : "font-medium px-1",
          )}
        >
          {resolvePreviewBinding(source, "text", labelText).text}
        </div>
      );
    case "alert": {
      const title = resolvePreviewBinding(source, "title", labelText).text;
      const desc = resolvePreviewBinding(source, "description", "Status notification banner").text;
      const iconName = resolvePreviewBinding(
        source,
        "icon",
        binding.propMappings?.icon || "",
      ).text.trim();
      return (
        <Alert
          variant={binding.variant === "destructive" ? "destructive" : "default"}
          className="w-full h-full py-2 px-3 overflow-visible"
        >
          {iconName && <StudioLucideIcon name={iconName} className="size-4" />}
          {slots?.content ? (
            <div className="col-start-2 flex flex-col gap-0.5 min-w-0">
              {renderSlotOrFallback("content", null)}
            </div>
          ) : !slots ? (
            <>
              <AlertTitle className="text-xs font-semibold">
                <InlineBrickText ctx={ctx} propKey="title" value={title} />
              </AlertTitle>
              <AlertDescription className="text-[11px] truncate">
                <InlineBrickText ctx={ctx} propKey="description" target="description" value={desc} />
              </AlertDescription>
            </>
          ) : null}
        </Alert>
      );
    }
    case "alert-title": {
      const titleText = resolvePreviewBinding(source, "label", labelText || "Heads up!").text;
      return <AlertTitle className="text-xs font-semibold">{titleText}</AlertTitle>;
    }
    case "alert-description": {
      const descText = resolvePreviewBinding(
        source,
        "label",
        labelText || "Alert description",
      ).text;
      return <AlertDescription className="text-[11px]">{descText}</AlertDescription>;
    }
    case "alert-action": {
      return (
        <AlertAction>
          {slots?.content ? (
            renderSlotOrFallback("content", null)
          ) : (
            <span className="text-[10px] text-muted-foreground">Drop Action</span>
          )}
        </AlertAction>
      );
    }
    case "item": {
      const variantRaw = binding.variant;
      const variant: "default" | "outline" | "muted" =
        variantRaw === "outline" || variantRaw === "muted" ? variantRaw : "default";
      const sizeRaw = binding.propMappings?.itemSize;
      const size: "default" | "sm" | "xs" =
        sizeRaw === "sm" || sizeRaw === "xs" ? sizeRaw : "default";
      return (
        <Item variant={variant} size={size} className="w-full">
          {slots?.content ? (
            renderSlotOrFallback("content", null)
          ) : (
            <span className="text-xs text-muted-foreground">Drop Item Parts</span>
          )}
        </Item>
      );
    }
    case "item-group": {
      return (
        <ItemGroup className="w-full">
          {slots?.content ? (
            renderSlotOrFallback("content", null)
          ) : (
            <span className="text-xs text-muted-foreground">Drop Item nodes</span>
          )}
        </ItemGroup>
      );
    }
    case "item-separator": {
      return <ItemSeparator />;
    }
    case "item-media": {
      const variantRaw = binding.variant;
      const variant: "default" | "icon" | "image" =
        variantRaw === "icon" || variantRaw === "image" ? variantRaw : "default";
      const iconName = resolvePreviewBinding(
        source,
        "icon",
        binding.propMappings?.icon || "",
      ).text.trim();
      const hasChildren = Boolean(slots?.content?.children.length);
      return (
        <ItemMedia variant={variant}>
          {hasChildren ? (
            renderSlotOrFallback("content", null)
          ) : iconName ? (
            <StudioLucideIcon name={iconName} className="size-4 shrink-0" />
          ) : (
            <StudioLucideIcon name="Sparkles" className="size-4 shrink-0" />
          )}
        </ItemMedia>
      );
    }
    case "item-content": {
      return (
        <ItemContent>
          {slots?.content ? (
            renderSlotOrFallback("content", null)
          ) : (
            <span className="text-xs text-muted-foreground">Drop Item Title / Description</span>
          )}
        </ItemContent>
      );
    }
    case "item-title": {
      const titleText = resolvePreviewBinding(source, "label", labelText || "Item Title").text;
      return <ItemTitle>{titleText}</ItemTitle>;
    }
    case "item-description": {
      const descText = resolvePreviewBinding(
        source,
        "label",
        labelText || "Item description",
      ).text;
      return <ItemDescription>{descText}</ItemDescription>;
    }
    case "item-actions": {
      return (
        <ItemActions>
          {slots?.content ? (
            renderSlotOrFallback("content", null)
          ) : (
            <span className="text-[10px] text-muted-foreground">Drop Actions</span>
          )}
        </ItemActions>
      );
    }
    case "item-header": {
      return (
        <ItemHeader>
          {slots?.content ? (
            renderSlotOrFallback("content", null)
          ) : (
            <span className="text-[10px] text-muted-foreground">Drop Header</span>
          )}
        </ItemHeader>
      );
    }
    case "item-footer": {
      return (
        <ItemFooter>
          {slots?.content ? (
            renderSlotOrFallback("content", null)
          ) : (
            <span className="text-[10px] text-muted-foreground">Drop Footer</span>
          )}
        </ItemFooter>
      );
    }
    case "attachment": {
      const stateRaw = resolvePreviewBinding(
        source,
        "attachmentState",
        binding.propMappings?.attachmentState || "done",
      ).text;
      const state: AttachmentState =
        stateRaw === "idle" ||
        stateRaw === "uploading" ||
        stateRaw === "processing" ||
        stateRaw === "error"
          ? stateRaw
          : "done";
      const sizeRaw = resolvePreviewBinding(
        source,
        "attachmentSize",
        binding.propMappings?.attachmentSize || "default",
      ).text;
      const size: AttachmentSize =
        sizeRaw === "sm" || sizeRaw === "xs" ? sizeRaw : "default";
      const orientationRaw = resolvePreviewBinding(
        source,
        "orientation",
        binding.propMappings?.orientation || "horizontal",
      ).text;
      const orientation: AttachmentOrientation =
        orientationRaw === "vertical" ? "vertical" : "horizontal";
      return (
        <Attachment state={state} size={size} orientation={orientation} className="w-full">
          {slots?.content ? (
            renderSlotOrFallback("content", null)
          ) : (
            <span className="text-xs text-muted-foreground">Drop Attachment Parts</span>
          )}
        </Attachment>
      );
    }
    case "attachment-group": {
      return (
        <AttachmentGroup>
          {slots?.content ? (
            renderSlotOrFallback("content", null)
          ) : (
            <span className="text-xs text-muted-foreground">Drop Attachment cards</span>
          )}
        </AttachmentGroup>
      );
    }
    case "attachment-media": {
      const variant = binding.variant === "image" ? "image" : "icon";
      const iconName = resolvePreviewBinding(
        source,
        "icon",
        binding.propMappings?.icon || "FileText",
      ).text.trim();
      const src = resolvePreviewBinding(source, "src", studioNode?.src || "").text.trim();
      const hasChildren = Boolean(slots?.content?.children.length);
      return (
        <AttachmentMedia variant={variant}>
          {hasChildren ? (
            renderSlotOrFallback("content", null)
          ) : variant === "image" && src ? (
            <img src={src} alt={labelText || "Attachment"} />
          ) : (
            <StudioLucideIcon name={iconName || "FileText"} className="size-4 shrink-0" />
          )}
        </AttachmentMedia>
      );
    }
    case "attachment-content": {
      return (
        <AttachmentContent>
          {slots?.content ? (
            renderSlotOrFallback("content", null)
          ) : (
            <span className="text-xs text-muted-foreground">Drop Title / Description</span>
          )}
        </AttachmentContent>
      );
    }
    case "attachment-title": {
      const titleText = resolvePreviewBinding(
        source,
        "label",
        labelText || "sales-dashboard.pdf",
      ).text;
      return <AttachmentTitle>{titleText}</AttachmentTitle>;
    }
    case "attachment-description": {
      const descText = resolvePreviewBinding(
        source,
        "label",
        labelText || "PDF · 2.4 MB",
      ).text;
      return <AttachmentDescription>{descText}</AttachmentDescription>;
    }
    case "attachment-actions": {
      return (
        <AttachmentActions>
          {slots?.content ? (
            renderSlotOrFallback("content", null)
          ) : (
            <span className="text-[10px] text-muted-foreground">Drop Actions</span>
          )}
        </AttachmentActions>
      );
    }
    case "attachment-action": {
      const iconName = resolvePreviewBinding(
        source,
        "icon",
        binding.propMappings?.icon || "X",
      ).text.trim();
      const btnSizeRaw = binding.propMappings?.buttonSize;
      const btnSize: "icon-xs" | "sm" | "default" =
        btnSizeRaw === "sm" || btnSizeRaw === "default" ? btnSizeRaw : "icon-xs";
      const variantRaw = binding.variant;
      const variant: "ghost" | "outline" | "default" | "destructive" =
        variantRaw === "outline" ||
        variantRaw === "default" ||
        variantRaw === "destructive"
          ? variantRaw
          : "ghost";
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        Boolean(binding.propMappings?.disabled),
      );
      return (
        <AttachmentAction
          size={btnSize}
          variant={variant}
          disabled={isDisabled}
          aria-label={labelText || "Remove attachment"}
          className={cn(!devicePreview && "pointer-events-none")}
        >
          <StudioLucideIcon name={iconName || "X"} className="size-3.5 shrink-0" />
        </AttachmentAction>
      );
    }
    case "attachment-trigger": {
      const ariaLabel = resolvePreviewBinding(
        source,
        "label",
        labelText || "Open attachment",
      ).text;
      return (
        <AttachmentTrigger
          aria-label={ariaLabel}
          className={cn(!devicePreview && "pointer-events-none")}
        />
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
            <InlineBrickText ctx={ctx} propKey="label" target="label" value={labelText} className="font-medium truncate" />
            {showPct && (
              <span className="text-muted-foreground font-mono">
                {(!devicePreview && valPrev.badgeToken) || `${numVal}%`}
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
          {labelText && <InlineBrickText ctx={ctx} propKey="label" target="label" value={labelText} />}
        </div>
      );
    case "kbd":
      return (
        <Kbd>
          <InlineBrickText ctx={ctx} propKey="label" target="label" value={labelText || "⌘ K"} />
        </Kbd>
      );
    case "empty": {
      const title = resolvePreviewBinding(source, "title", "No items yet").text;
      const desc = resolvePreviewBinding(source, "description", "Create your first item to get started.").text;
      const iconName = resolvePreviewBinding(source, "icon", "").text.trim();
      return (
        <Empty className="border bg-card/50 p-4">
          {(slots?.header || !slots || iconName) && (
            <EmptyHeader>
              {iconName && (
                <div className="mb-1 flex size-9 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <StudioLucideIcon name={iconName} className="size-4" />
                </div>
              )}
              {slots?.header ? (
                renderSlotOrFallback("header", null)
              ) : !slots ? (
                <>
                  <EmptyTitle>
                    <InlineBrickText ctx={ctx} propKey="title" value={title} />
                  </EmptyTitle>
                  <EmptyDescription>
                    <InlineBrickText ctx={ctx} propKey="description" target="description" value={desc} />
                  </EmptyDescription>
                </>
              ) : null}
            </EmptyHeader>
          )}
          {(slots?.actions || (!slots && !devicePreview)) && (
            <EmptyContent>
              {renderSlotOrFallback(
                "actions",
                devicePreview ? null : (
                  <span className="text-[10px] text-muted-foreground">Drop action button into Actions slot</span>
                ),
              )}
            </EmptyContent>
          )}
        </Empty>
      );
    }
    case "separator": {
      if (ctx.overlayKind === "dropdown-menu") {
        return (
          <div
            data-slot="dropdown-menu-separator"
            className="bg-border/50 -mx-1 my-1 h-px w-[calc(100%+0.5rem)]"
          />
        );
      }
      const orientRaw = resolvePreviewBinding(source, "orientation", "horizontal").text;
      const orient: SeparatorOrientation = orientRaw === "vertical" ? "vertical" : "horizontal";
      const decorative = resolvePreviewBool(source, "decorative", true);
      const baseStyle = styleConfigToReactStyle(binding.style) || {};
      const isFixedHeight = ctx.studioNode?.layout?.heightMode === "fixed";
      const isFixedWidth = ctx.studioNode?.layout?.widthMode === "fixed";
      const sepStyle = {
        ...baseStyle,
        ...(orient === "vertical"
          ? { width: isFixedWidth ? "100%" : "1px" }
          : { height: isFixedHeight ? "100%" : "1px" }),
      } as React.ComponentProps<typeof Separator>["style"];
      return (
        <Separator
          orientation={orient}
          decorative={decorative}
          style={sepStyle}
          className={cn(
            orient === "vertical"
              ? "h-full min-h-4 data-[orientation=vertical]:w-auto"
              : "w-full data-[orientation=horizontal]:h-auto",
          )}
        />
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
      const cardSize =
        binding.componentType === "card" && binding.propMappings?.cardSize === "sm"
          ? "sm"
          : "default";
      const cardHeaderSlotGridClass =
        "has-[[data-slot=card-action]]:[&>[data-node-id]]:!grid has-[[data-slot=card-action]]:[&>[data-node-id]]:grid-cols-[1fr_auto] has-[[data-slot=card-action]]:[&>[data-node-id]]:auto-rows-min has-[[data-slot=card-action]]:[&>[data-node-id]]:items-start has-[[data-slot=card-action]]:[&>[data-node-id]]:gap-x-3 has-[[data-slot=card-action]]:[&>[data-node-id]]:gap-y-1 [&>[data-node-id]>*:has([data-slot=card-action])]:col-start-2 [&>[data-node-id]>*:has([data-slot=card-action])]:row-span-2 [&>[data-node-id]>*:has([data-slot=card-action])]:row-start-1 [&>[data-node-id]>*:has([data-slot=card-action])]:self-start [&>[data-node-id]>*:has([data-slot=card-action])]:justify-self-end [&>[data-node-id]>*:has([data-slot=card-action])]:w-auto";
      return (
        <Card size={cardSize} className="w-full h-full overflow-visible">
          {(slots?.header || !slots) && (
            <CardHeader className={cn("shrink-0", slots?.header && cardHeaderSlotGridClass)}>
              {slots?.header ? (
                renderSlotOrFallback("header", null)
              ) : (
                <>
                  <CardTitle className="truncate">
                    <InlineBrickText ctx={ctx} propKey="title" value={title} />
                  </CardTitle>
                  {(desc || (!devicePreview && !ctx.readOnly)) && (
                    <CardDescription className="truncate">
                      <InlineBrickText
                        ctx={ctx}
                        propKey="description"
                        target="description"
                        value={desc || (binding.componentType === "card" ? "Card Description" : "Supporting text")}
                        className={!desc ? "opacity-50 italic" : undefined}
                      />
                    </CardDescription>
                  )}
                </>
              )}
            </CardHeader>
          )}
          {(slots?.content || (!slots && (binding.elements?.length || !devicePreview))) && (
            <CardContent className="flex-1 flex flex-col gap-2">
              {slots?.content ? (
                renderSlotOrFallback("content", null)
              ) : binding.elements && binding.elements.length > 0 ? (
                binding.elements.map((el) => renderInnerElement(el))
              ) : devicePreview ? null : (
                <div className="text-[11px] text-muted-foreground border border-dashed rounded p-2 text-center">
                  {binding.valueStateName ? `{${binding.valueStateName}}` : "Card / Form Content Slot"}
                </div>
              )}
            </CardContent>
          )}
          {(hasFooterSlot || (!devicePreview && slots?.footer)) && (
            <CardFooter>
              {renderSlotOrFallback("footer", null)}
            </CardFooter>
          )}
        </Card>
      );
    }
    case "card-header": {
      const hasHeaderChildren = Boolean(slots?.content?.children.length);
      const hdrTitle = resolvePreviewBinding(source, "title", "").text;
      const hdrDesc = resolvePreviewBinding(source, "description", "").text;
      const cardHeaderSlotGridClass =
        "has-[[data-slot=card-action]]:[&>[data-node-id]]:!grid has-[[data-slot=card-action]]:[&>[data-node-id]]:grid-cols-[1fr_auto] has-[[data-slot=card-action]]:[&>[data-node-id]]:auto-rows-min has-[[data-slot=card-action]]:[&>[data-node-id]]:items-start has-[[data-slot=card-action]]:[&>[data-node-id]]:gap-x-3 has-[[data-slot=card-action]]:[&>[data-node-id]]:gap-y-1 [&>[data-node-id]>*:has([data-slot=card-action])]:col-start-2 [&>[data-node-id]>*:has([data-slot=card-action])]:row-span-2 [&>[data-node-id]>*:has([data-slot=card-action])]:row-start-1 [&>[data-node-id]>*:has([data-slot=card-action])]:self-start [&>[data-node-id]>*:has([data-slot=card-action])]:justify-self-end [&>[data-node-id]>*:has([data-slot=card-action])]:w-auto";
      return (
        <CardHeader className={cn("w-full", hasHeaderChildren && cardHeaderSlotGridClass)}>
          {hasHeaderChildren ? (
            renderSlotOrFallback("content", null)
          ) : (
            <>
              <CardTitle>{hdrTitle || labelText || "Card Title"}</CardTitle>
              {hdrDesc && <CardDescription>{hdrDesc}</CardDescription>}
            </>
          )}
        </CardHeader>
      );
    }
    case "card-title": {
      const titleText = resolvePreviewBinding(source, "text", labelText || "Card Title").text;
      return (
        <CardTitle>
          <InlineBrickText ctx={ctx} propKey="text" value={titleText} />
        </CardTitle>
      );
    }
    case "card-description": {
      const descText = resolvePreviewBinding(source, "text", labelText || "Card Description").text;
      return (
        <CardDescription>
          <InlineBrickText ctx={ctx} propKey="text" value={descText} />
        </CardDescription>
      );
    }
    case "card-action": {
      const hasActionChildren = Boolean(slots?.content?.children.length);
      return (
        <CardAction>
          {hasActionChildren ? (
            renderSlotOrFallback("content", null)
          ) : devicePreview ? null : (
            <div className="text-[11px] text-muted-foreground border border-dashed rounded px-2 py-0.5">
              Drop Button
            </div>
          )}
        </CardAction>
      );
    }
    case "card-content": {
      const hasChildren = Boolean(slots?.content?.children.length);
      const contentText = resolvePreviewBinding(source, "text", labelText || "Card Content").text;
      return (
        <CardContent className="w-full">
          {hasChildren ? (
            renderSlotOrFallback("content", null)
          ) : (
            <p>
              <InlineBrickText ctx={ctx} propKey="text" value={contentText} />
            </p>
          )}
        </CardContent>
      );
    }
    case "card-footer": {
      const hasChildren = Boolean(slots?.content?.children.length);
      const footerText = resolvePreviewBinding(source, "text", labelText || "Card Footer").text;
      return (
        <CardFooter className="w-full">
          {hasChildren ? (
            renderSlotOrFallback("content", null)
          ) : (
            <p>
              <InlineBrickText ctx={ctx} propKey="text" value={footerText} />
            </p>
          )}
        </CardFooter>
      );
    }
    case "div":
    case "container":
      return (
        <div
          className={cn(
            "w-full h-full rounded-md p-2 flex flex-col gap-1.5 overflow-hidden",
            !devicePreview && "border border-dashed border-border/80 bg-muted/20",
          )}
        >
          {!devicePreview && (
            <span className="text-[10px] font-mono text-muted-foreground uppercase">{labelText}</span>
          )}
          <div className="flex-1 flex flex-col gap-1.5">
            {(binding.elements || []).map((el) => renderInnerElement(el))}
          </div>
        </div>
      );
    case "table": {
      const rowsPrev = resolvePreviewBinding(source, "rows", "");
      const caption = resolvePreviewBinding(
        source,
        "tableCaption",
        studioNode?.propMappings?.tableCaption ?? "",
      ).text;
      const footerLabel = resolvePreviewBinding(
        source,
        "tableFooterLabel",
        studioNode?.propMappings?.tableFooterLabel ?? "",
      ).text;
      const footerValue = resolvePreviewBinding(
        source,
        "tableFooterValue",
        studioNode?.propMappings?.tableFooterValue ?? "",
      ).text;
      const hasFooter = Boolean(footerLabel || footerValue);
      const previewRowCount = Math.max(
        1,
        Math.min(20, studioNode?.propMappings?.tablePreviewRows ?? 2),
      );
      const cols =
        collection?.columns && collection.columns.length > 0
          ? collection.columns
          : [
              { id: "c1", header: labelText, accessorPath: "name", cellKind: "text" as const },
              { id: "c2", header: "Status", accessorPath: "status", cellKind: "badge" as const },
              { id: "c3", header: "Updated", accessorPath: "updatedAt", cellKind: "text" as const },
            ];
      return (
        <div className="w-full h-full rounded-md border bg-card overflow-hidden flex flex-col">
          {!devicePreview && rowsPrev.badgeToken && (
            <div className="px-2.5 py-1 border-b bg-muted/30 flex items-center justify-between text-[10px] font-mono text-sky-400">
              <span>rows ← {rowsPrev.badgeToken}</span>
              <span>{cols.length} cols</span>
            </div>
          )}
          <Table>
            {caption && <TableCaption className="pb-2">{caption}</TableCaption>}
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
              {Array.from({ length: previewRowCount }).map((_, rowIdx) => (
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
            {hasFooter && (
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={Math.max(1, cols.length - 1)} className="py-2 text-xs font-medium">
                    {footerLabel}
                  </TableCell>
                  {cols.length > 1 && (
                    <TableCell className="py-2 text-xs text-right font-medium">
                      {footerValue}
                    </TableCell>
                  )}
                </TableRow>
              </TableFooter>
            )}
          </Table>
        </div>
      );
    }
    case "scroll-area":
      return (
        <ScrollArea className="w-full h-44 rounded-md border bg-card p-2">
          {renderSlotOrFallback(
            "content",
            devicePreview ? null : (
              <div className="text-xs text-muted-foreground p-2">Scrollable Content Slot</div>
            ),
          )}
        </ScrollArea>
      );
    case "resizable-panel-group": {
      const rawOrient = resolvePreviewBinding(
        source,
        "orientation",
        studioNode?.propMappings?.orientation ?? "horizontal",
      ).text;
      const orientation = rawOrient === "vertical" ? "vertical" : "horizontal";
      const content = renderSlotOrFallback(
        "content",
        devicePreview ? null : (
          <div className="text-xs text-muted-foreground p-2">Empty Resizable Panel Group</div>
        ),
      );
      if (!devicePreview) {
        return (
          <div
            data-slot="resizable-panel-group"
            data-orientation={orientation}
            className={cn(
              "flex w-full h-full min-h-[120px] rounded-md border overflow-hidden",
              orientation === "vertical" ? "flex-col" : "flex-row",
            )}
          >
            {content}
          </div>
        );
      }
      return (
        <ResizablePanelGroup
          direction={orientation}
          className="w-full h-full min-h-[120px] rounded-md border"
        >
          {content}
        </ResizablePanelGroup>
      );
    }
    case "resizable-panel": {
      const defaultSize = studioNode?.propMappings?.defaultSize;
      const minSize = studioNode?.propMappings?.minSize;
      const maxSize = studioNode?.propMappings?.maxSize;
      const panelContent = renderSlotOrFallback(
        "content",
        <div className="flex h-full items-center justify-center p-4 text-xs font-medium text-muted-foreground">
          {labelText || "Panel"}
        </div>,
      );
      if (!devicePreview) {
        return (
          <div
            data-slot="resizable-panel"
            style={{ flexGrow: defaultSize ?? 50, flexBasis: 0 }}
            className="min-w-0 min-h-0 flex-1 overflow-auto"
          >
            {panelContent}
          </div>
        );
      }
      return (
        <ResizablePanel defaultSize={defaultSize} minSize={minSize} maxSize={maxSize}>
          {panelContent}
        </ResizablePanel>
      );
    }
    case "resizable-handle": {
      const withHandle = resolvePreviewBool(
        source,
        "withHandle",
        studioNode?.propMappings?.withHandle ?? false,
      );
      if (!devicePreview) {
        return (
          <div
            data-slot="resizable-handle"
            className="bg-border relative flex items-center justify-center shrink-0 w-px h-full min-h-[24px]"
          >
            {withHandle && <div className="bg-border h-6 w-1.5 rounded-lg z-10 shrink-0" />}
          </div>
        );
      }
      return <ResizableHandle withHandle={withHandle} />;
    }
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
                    <BreadcrumbLink
                      href={opt.href || "#"}
                      onClick={(e) => {
                        e.preventDefault();
                        if (devicePreview && opt.href && onNavigateRoute) {
                          onNavigateRoute(opt.href);
                        }
                      }}
                    >
                      {opt.label}
                    </BreadcrumbLink>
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
      return <InteractivePagination initialPage={curPage} devicePreview={devicePreview} />;
    }
    case "chat":
      return (
        <InteractiveChatBrick
          title={resolvePreviewBinding(source, "chatTitle", binding.propMappings?.chatTitle || labelText).text}
          emptyTitle={resolvePreviewBinding(source, "chatEmptyTitle", binding.propMappings?.chatEmptyTitle || "AI Chat Thread").text}
          placeholder={resolvePreviewBinding(source, "chatPlaceholder", binding.propMappings?.chatPlaceholder || "Type a message...").text}
          devicePreview={devicePreview}
        />
      );
    case "model-selector": {
      const placeholder = resolvePreviewBinding(
        source,
        "placeholder",
        studioNode?.propMappings?.placeholder ?? "Ask the agent to change your code...",
      ).text;
      const defaultModel = resolvePreviewBinding(
        source,
        "selectedModel",
        studioNode?.propMappings?.selectedModel ?? "gpt-5",
      ).text;
      const rawEffort = resolvePreviewBinding(
        source,
        "reasoningEffort",
        studioNode?.propMappings?.reasoningEffort ?? "medium",
      ).text;
      const defaultEffort =
        rawEffort === "low" || rawEffort === "high" ? rawEffort : "medium";
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        studioNode?.propMappings?.disabled ?? false,
      );
      return (
        <InteractiveModelSelector
          placeholder={placeholder}
          defaultModel={defaultModel}
          defaultEffort={defaultEffort}
          disabled={isDisabled}
          devicePreview={devicePreview}
        />
      );
    }
    default:
      return (
        <div className="w-full h-full rounded border bg-card px-3 py-2 flex items-center text-xs font-medium">
          {labelText}
        </div>
      );
  }
}
