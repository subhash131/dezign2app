"use client";

import React from "react";
import { motion } from "framer-motion";
import {
  ComponentElementBinding,
  CustomStudioComponent,
  DesignStyleConfig,
  MotionPreset,
  SectionComponentBinding,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Textarea } from "@workspace/ui/components/textarea";
import { Badge } from "@workspace/ui/components/badge";
import { Switch } from "@workspace/ui/components/switch";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { Slider } from "@workspace/ui/components/slider";
import { Progress } from "@workspace/ui/components/progress";
import { Alert, AlertDescription, AlertTitle } from "@workspace/ui/components/alert";
import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { Separator } from "@workspace/ui/components/separator";
import {
  Card,
  CardContent,
  CardDescription,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { Layers, MessageSquare, PanelLeft, PanelTop, Sparkles } from "lucide-react";
import {
  resolveSidebarDisplayGroups,
  resolveTopbarDisplayItems,
} from "./studioLayoutUtils";

const RADIUS_PX: Record<string, string> = {
  none: "0px",
  sm: "4px",
  md: "8px",
  lg: "12px",
  xl: "16px",
  full: "9999px",
};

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
  customComponents?: CustomStudioComponent[];
  motionReplayKey?: number;
  onOpenOverlay?: (bindingId: string) => void;
}

export function StudioBrickRenderer({
  binding,
  customComponents = [],
  motionReplayKey = 0,
  onOpenOverlay,
}: StudioBrickRendererProps) {
  const labelText = binding.label || binding.name || binding.componentType;
  const inlineStyle = styleConfigToReactStyle(binding.style);
  const hasMotion = Boolean(binding.motionPreset && binding.motionPreset.preset !== "none");
  const motionProps = hasMotion ? resolveMotionAnimation(binding.motionPreset) : {};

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

    switch (binding.componentType) {
      case "button":
        return (
          <Button
            variant={(binding.variant as "default" | "secondary" | "outline" | "destructive" | "ghost" | "link") || "default"}
            size={(binding.propMappings?.buttonSize as "default" | "sm" | "lg" | "icon") || "default"}
            className="w-full h-full pointer-events-none"
          >
            {labelText}
          </Button>
        );
      case "input":
        return (
          <div className="w-full h-full flex flex-col justify-center gap-1">
            {binding.propMappings?.hasLabel !== false && (
              <span className="text-[11px] font-medium text-foreground/80 truncate">{labelText}</span>
            )}
            <Input
              readOnly
              type={binding.propMappings?.inputType || "text"}
              placeholder={binding.propMappings?.placeholder || `Enter ${labelText}...`}
              className="h-8 text-xs pointer-events-none"
            />
          </div>
        );
      case "textarea":
        return (
          <Textarea
            readOnly
            placeholder={binding.propMappings?.placeholder || labelText}
            className="w-full h-full min-h-0 text-xs resize-none pointer-events-none"
          />
        );
      case "select":
        return (
          <div className="w-full h-full flex flex-col justify-center gap-1">
            <span className="text-[11px] font-medium text-foreground/80 truncate">{labelText}</span>
            <Select>
              <SelectTrigger className="h-8 text-xs pointer-events-none">
                <SelectValue placeholder={labelText} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1">Option 1</SelectItem>
              </SelectContent>
            </Select>
          </div>
        );
      case "switch":
        return (
          <div className="w-full h-full flex items-center gap-2 px-2 text-xs">
            <Switch checked={true} className="pointer-events-none" />
            <span className="truncate font-medium">{labelText}</span>
          </div>
        );
      case "checkbox":
        return (
          <div className="w-full h-full flex items-center gap-2 px-2 text-xs">
            <Checkbox checked={true} className="pointer-events-none" />
            <span className="truncate font-medium">{labelText}</span>
          </div>
        );
      case "slider":
        return (
          <div className="w-full h-full flex flex-col justify-center gap-2 px-2">
            <span className="text-[11px] font-medium">{labelText}</span>
            <Slider defaultValue={[60]} max={100} className="pointer-events-none" />
          </div>
        );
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
            {labelText}
          </div>
        );
      case "alert":
        return (
          <Alert
            variant={binding.variant === "destructive" ? "destructive" : "default"}
            className="w-full h-full py-2 px-3 overflow-hidden"
          >
            <AlertTitle className="text-xs font-semibold">{labelText}</AlertTitle>
            <AlertDescription className="text-[11px] truncate">
              {binding.description || "Status notification banner"}
            </AlertDescription>
          </Alert>
        );
      case "avatar":
        return (
          <div className="w-full h-full flex items-center justify-center">
            <Avatar className="h-9 w-9">
              <AvatarFallback>{labelText.slice(0, 2).toUpperCase()}</AvatarFallback>
            </Avatar>
          </div>
        );
      case "progress":
        return (
          <div className="w-full h-full flex flex-col justify-center gap-1.5 px-1">
            <div className="flex justify-between text-[11px]">
              <span className="font-medium truncate">{labelText}</span>
              <span className="text-muted-foreground font-mono">65%</span>
            </div>
            <Progress value={65} />
          </div>
        );
      case "skeleton":
        return <Skeleton className="w-full h-full rounded-md" />;
      case "separator":
        return (
          <div className="w-full h-full flex items-center">
            <Separator />
          </div>
        );
      case "card":
      case "form":
        return (
          <Card className="w-full h-full overflow-hidden flex flex-col">
            <CardHeader className="py-2.5 px-3 pb-1.5 shrink-0">
              <CardTitle className="text-sm font-semibold truncate">{labelText}</CardTitle>
              {binding.description && (
                <CardDescription className="text-[11px] truncate">
                  {binding.description}
                </CardDescription>
              )}
            </CardHeader>
            <CardContent className="p-3 pt-1 flex-1 flex flex-col gap-2 overflow-hidden">
              {binding.elements && binding.elements.length > 0 ? (
                binding.elements.map((el) => renderInnerElement(el))
              ) : (
                <div className="text-[11px] text-muted-foreground border border-dashed rounded p-2 text-center">
                  {binding.valueStateName ? `{${binding.valueStateName}}` : "Card / Form Container"}
                </div>
              )}
            </CardContent>
          </Card>
        );
      case "container":
        return (
          <div className="w-full h-full rounded-md border border-dashed border-border/80 bg-muted/20 p-2 flex flex-col gap-1.5 overflow-hidden">
            <span className="text-[10px] font-mono text-muted-foreground uppercase">{labelText}</span>
            <div className="flex-1 flex flex-col gap-1.5">
              {(binding.elements || []).map((el) => renderInnerElement(el))}
            </div>
          </div>
        );
      case "table":
        return (
          <div className="w-full h-full rounded-md border bg-card overflow-hidden flex flex-col">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="h-8 text-xs">{labelText}</TableHead>
                  <TableHead className="h-8 text-xs">Status</TableHead>
                  <TableHead className="h-8 text-xs">Updated</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell className="py-2 text-xs">Sample Row 1</TableCell>
                  <TableCell className="py-2 text-xs">Active</TableCell>
                  <TableCell className="py-2 text-xs text-muted-foreground">Just now</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="py-2 text-xs">Sample Row 2</TableCell>
                  <TableCell className="py-2 text-xs">Pending</TableCell>
                  <TableCell className="py-2 text-xs text-muted-foreground">2m ago</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        );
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
                className="flex-1 rounded border border-dashed p-2 text-xs text-muted-foreground overflow-auto"
              >
                {t.elements && t.elements.length > 0 ? (
                  <div className="flex flex-col gap-1.5">
                    {t.elements.map((el) => renderInnerElement(el))}
                  </div>
                ) : (
                  t.content || `${t.label} tab content`
                )}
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
          <Accordion type="single" collapsible defaultValue={items[0]?.id} className="w-full h-full bg-card px-2 overflow-auto">
            {items.map((item) => (
              <AccordionItem key={item.id} value={item.id}>
                <AccordionTrigger className="text-xs py-2">{item.label}</AccordionTrigger>
                <AccordionContent className="text-xs text-muted-foreground">
                  {item.content || "Accordion body"}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        );
      }
      case "dialog":
      case "sheet":
      case "popover":
      case "dropdown-menu":
        return (
          <div className="w-full h-full flex items-center gap-1.5">
            <Button
              variant={(binding.variant as "default" | "outline" | "secondary") || "outline"}
              size="sm"
              className="w-full h-full justify-between text-xs"
              onClick={(e) => {
                e.stopPropagation();
                onOpenOverlay?.(binding.id);
              }}
            >
              <span className="truncate">{binding.overlayConfig?.triggerLabel || labelText}</span>
              <Badge variant="secondary" className="text-[9px] px-1 py-0 ml-1 shrink-0">
                <Layers className="w-2.5 h-2.5 mr-0.5" />
                {binding.componentType}
              </Badge>
            </Button>
          </div>
        );
      case "topbar": {
        const pm = binding.propMappings || {};
        const title = pm.topbarTitle || labelText || "App Header";
        const navItems = resolveTopbarDisplayItems(binding);
        const showAuth = pm.showAuthButtons ?? true;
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
        const pm = binding.propMappings || {};
        const title = pm.sidebarTitle || labelText || "Navigation";
        const groups = resolveSidebarDisplayGroups(binding);
        return (
          <div className="w-full h-full rounded-md border bg-card p-2.5 flex flex-col gap-2 overflow-auto">
            <div className="flex items-center justify-between gap-1.5 pb-1.5 border-b border-border/50 shrink-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold min-w-0">
                <PanelLeft className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span className="truncate">{title}</span>
              </div>
              <Badge variant="outline" className="text-[9px] px-1 py-0 shrink-0">
                {pm.sidebarSide || "left"}
              </Badge>
            </div>
            <div className="space-y-2.5 flex-1 min-h-0">
              {groups.map((grp) => (
                <div key={grp.id} className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-muted-foreground px-1">
                    <span className="truncate">{grp.label}</span>
                    {grp.mode === "dynamic" && (
                      <span className="text-[9px] font-mono text-sky-400">
                        {grp.bindingName ? `{${grp.bindingName}}` : "dynamic"}
                      </span>
                    )}
                  </div>
                  <div className="space-y-1">
                    {grp.items.length > 0 ? (
                      grp.items.map((item, idx) => {
                        const isAction =
                          item.itemType === "action" ||
                          Boolean(item.actionId || item.actionName);
                        return (
                          <div
                            key={item.id || idx}
                            className="px-2 py-1 rounded text-[11px] text-foreground/85 bg-muted/40 flex items-center justify-between gap-1.5 truncate"
                          >
                            <span className="truncate">{item.name}</span>
                            {isAction && (
                              <span className="text-[9px] font-mono text-amber-400 shrink-0">
                                action
                              </span>
                            )}
                          </div>
                        );
                      })
                    ) : grp.mode === "dynamic" ? (
                      <div className="px-2 py-1 rounded border border-dashed text-[10px] text-muted-foreground">
                        Dynamic items ({grp.bindingName || "store"})
                      </div>
                    ) : (
                      <div className="px-2 py-1 rounded text-[10px] text-muted-foreground">
                        No items
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      }
      case "chat":
        return (
          <div className="w-full h-full rounded-lg border bg-card p-3 flex flex-col justify-between overflow-hidden">
            <div className="flex items-center gap-2 border-b pb-2">
              <MessageSquare className="w-4 h-4 text-primary" />
              <span className="text-xs font-semibold">{binding.propMappings?.chatTitle || labelText}</span>
            </div>
            <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground">
              {binding.propMappings?.chatEmptyTitle || "AI Chat Thread"}
            </div>
            <Input
              readOnly
              placeholder={binding.propMappings?.chatPlaceholder || "Type a message..."}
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
        className="w-full h-full min-w-0 min-h-0 overflow-hidden"
        style={inlineStyle}
        {...motionProps}
      >
        {renderBody()}
      </motion.div>
    );
  }

  return (
    <div className="w-full h-full min-w-0 min-h-0 overflow-hidden" style={inlineStyle}>
      {renderBody()}
    </div>
  );
}
