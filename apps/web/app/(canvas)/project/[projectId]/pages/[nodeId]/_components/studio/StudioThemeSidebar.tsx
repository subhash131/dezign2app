"use client";

import React, { useMemo, useState } from "react";
import {
  STUDIO_FONT_PRESETS,
  STUDIO_MONO_FONT_PRESETS,
  STUDIO_RADIUS_PRESETS,
  STUDIO_THEME_PRESETS,
  ThemeDesignTokens,
  ThemeModeTokens,
  cssColorToHex,
  formatCssVarsLines,
  resolveThemeTokens,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import { LocalInput } from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/common/LocalInput";
import { Label } from "@workspace/ui/components/label";
import { ScrollArea } from "@workspace/ui/components/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Moon,
  Palette,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Type,
} from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import { toast } from "sonner";

export interface StudioThemeSidebarProps {
  appName?: string;
  appSlug?: string;
  themeTokens: ThemeDesignTokens;
  previewDark?: boolean;
  onPreviewDarkChange?: (dark: boolean) => void;
  onUpdateThemeTokens: (patch: Partial<ThemeDesignTokens>) => void;
  onResetTheme?: () => void;
  className?: string;
  embedded?: boolean;
}

interface ColorTokenFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

function ColorTokenField({ label, value, onChange }: ColorTokenFieldProps) {
  const hexValue = useMemo(() => cssColorToHex(value, "#18181b"), [value]);

  return (
    <div className="flex items-center justify-between gap-2">
      <Label className="text-[11px] text-muted-foreground truncate shrink-0 min-w-[88px]">
        {label}
      </Label>
      <div className="flex items-center gap-1.5 flex-1 min-w-0">
        <label
          className="relative w-6 h-6 rounded-md border border-border/80 shrink-0 overflow-hidden cursor-pointer shadow-xs"
          style={{ background: value }}
          title={`Pick ${label} color`}
        >
          <input
            type="color"
            value={hexValue}
            onChange={(e) => onChange(e.target.value)}
            className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
          />
        </label>
        <LocalInput
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-6 px-2 text-[10px] font-mono bg-background/60 min-w-0"
          spellCheck={false}
        />
      </div>
    </div>
  );
}

const BRAND_AND_SURFACE_FIELDS: ReadonlyArray<{
  key: keyof ThemeModeTokens;
  label: string;
}> = [
  { key: "primary", label: "Primary" },
  { key: "primaryForeground", label: "Primary Text" },
  { key: "background", label: "Background" },
  { key: "foreground", label: "Text" },
  { key: "card", label: "Card" },
  { key: "cardForeground", label: "Card Text" },
  { key: "border", label: "Border" },
];

const SEMANTIC_TOKEN_FIELDS: ReadonlyArray<{
  key: keyof ThemeModeTokens;
  label: string;
}> = [
  { key: "secondary", label: "Secondary" },
  { key: "secondaryForeground", label: "Secondary Text" },
  { key: "muted", label: "Muted" },
  { key: "mutedForeground", label: "Muted Text" },
  { key: "accent", label: "Accent" },
  { key: "accentForeground", label: "Accent Text" },
  { key: "destructive", label: "Destructive" },
  { key: "destructiveForeground", label: "Destructive Text" },
  { key: "popover", label: "Popover" },
  { key: "popoverForeground", label: "Popover Text" },
  { key: "input", label: "Input" },
  { key: "ring", label: "Focus Ring" },
];

const SIDEBAR_TOKEN_FIELDS: ReadonlyArray<{
  key: keyof ThemeModeTokens;
  label: string;
}> = [
  { key: "sidebar", label: "Sidebar Bg" },
  { key: "sidebarForeground", label: "Sidebar Text" },
  { key: "sidebarPrimary", label: "Sidebar Primary" },
  { key: "sidebarPrimaryForeground", label: "Primary Text" },
  { key: "sidebarAccent", label: "Sidebar Accent" },
  { key: "sidebarAccentForeground", label: "Accent Text" },
  { key: "sidebarBorder", label: "Sidebar Border" },
  { key: "sidebarRing", label: "Sidebar Ring" },
];

export function StudioThemeSidebar({
  appName,
  appSlug,
  themeTokens,
  previewDark,
  onPreviewDarkChange,
  onUpdateThemeTokens,
  onResetTheme,
  className,
  embedded = false,
}: StudioThemeSidebarProps) {
  const resolved = useMemo(() => resolveThemeTokens(themeTokens), [themeTokens]);
  const [editMode, setEditMode] = useState<"light" | "dark">(() =>
    previewDark !== undefined
      ? previewDark
        ? "dark"
        : "light"
      : resolved.darkModeDefault
        ? "dark"
        : "light",
  );
  const [showSemanticColors, setShowSemanticColors] = useState(false);
  const [showSidebarColors, setShowSidebarColors] = useState(false);
  const [showCssOutput, setShowCssOutput] = useState(false);

  const activeModeTokens = editMode === "dark" ? resolved.dark : resolved.light;

  const handleSelectEditMode = (mode: "light" | "dark") => {
    setEditMode(mode);
    onPreviewDarkChange?.(mode === "dark");
  };

  const handleSelectPreset = (presetId: string) => {
    const preset = STUDIO_THEME_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onUpdateThemeTokens({
      presetId: preset.id,
      primaryColor: undefined,
      primaryForeground: undefined,
      backgroundColor: undefined,
      cardColor: undefined,
      borderColor: undefined,
      light: undefined,
      dark: undefined,
      radiusRem: themeTokens.radiusRem ?? preset.defaultRadiusRem,
    });
  };

  const handleTokenColorChange = (
    key: keyof ThemeModeTokens,
    nextValue: string,
  ) => {
    if (editMode === "dark") {
      onUpdateThemeTokens({
        dark: {
          ...(themeTokens.dark ?? {}),
          [key]: nextValue,
        },
      });
      return;
    }

    // Keep legacy top-level shorthand fields clear/synced when editing light tokens
    const legacyPatch: Partial<ThemeDesignTokens> = {};
    if (key === "primary") legacyPatch.primaryColor = undefined;
    if (key === "primaryForeground") legacyPatch.primaryForeground = undefined;
    if (key === "background") legacyPatch.backgroundColor = undefined;
    if (key === "card") legacyPatch.cardColor = undefined;
    if (key === "border") legacyPatch.borderColor = undefined;

    onUpdateThemeTokens({
      ...legacyPatch,
      light: {
        ...(themeTokens.light ?? {}),
        [key]: nextValue,
      },
    });
  };

  const handleReset = () => {
    if (onResetTheme) {
      onResetTheme();
      return;
    }
    onUpdateThemeTokens({
      presetId: "neutral",
      primaryColor: undefined,
      primaryForeground: undefined,
      backgroundColor: undefined,
      cardColor: undefined,
      borderColor: undefined,
      radiusRem: 0.625,
      fontSans: "inter",
      fontMono: "geist-mono",
      darkModeDefault: true,
      light: undefined,
      dark: undefined,
    });
    onPreviewDarkChange?.(true);
    setEditMode("dark");
  };

  const generatedGlobalsCss = useMemo(() => {
    const lightVars = formatCssVarsLines(resolved.light, {
      radiusRem: resolved.radiusRem,
    });
    const darkVars = formatCssVarsLines(resolved.dark);
    return `@import "@workspace/ui/globals.css";

:root {
${lightVars}
}

.dark {
${darkVars}
}

@theme inline {
  --font-sans: ${resolved.fontSans.cssFamily};
  --font-mono: ${resolved.fontMono.cssFamily};
}`;
  }, [resolved]);

  const handleCopyCss = async () => {
    try {
      await navigator.clipboard.writeText(generatedGlobalsCss);
      toast.success("Copied Tailwind v4 theme CSS");
    } catch {
      toast.error("Failed to copy CSS");
    }
  };

  const content = (
    <div className="p-3 space-y-4">
      {/* Default Mode (Generated <html className="dark"> & ThemeProvider) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label className="text-[11px] font-semibold">Default App Appearance</Label>
          <span className="text-[10px] font-mono text-muted-foreground">
            {resolved.darkModeDefault ? "Dark" : "Light"}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1 bg-background/70 border border-border rounded-md p-0.5">
          <button
            type="button"
            onClick={() => {
              onUpdateThemeTokens({ darkModeDefault: false });
              onPreviewDarkChange?.(false);
              setEditMode("light");
            }}
            className={cn(
              "flex items-center justify-center gap-1.5 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors",
              !resolved.darkModeDefault
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Sun className="w-3 h-3" />
            <span>Light</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onUpdateThemeTokens({ darkModeDefault: true });
              onPreviewDarkChange?.(true);
              setEditMode("dark");
            }}
            className={cn(
              "flex items-center justify-center gap-1.5 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors",
              resolved.darkModeDefault
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Moon className="w-3 h-3" />
            <span>Dark</span>
          </button>
        </div>
      </div>

      {/* Shadcn Color Presets */}
      <div className="space-y-2 pt-1 border-t border-border/60">
        <div className="flex items-center justify-between">
          <Label className="text-[11px] font-semibold flex items-center gap-1.5">
            <Sparkles className="w-3 h-3 text-primary" />
            <span>Shadcn Presets</span>
          </Label>
          <span className="text-[10px] text-muted-foreground font-mono">
            {resolved.presetId}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {STUDIO_THEME_PRESETS.map((preset) => {
            const isActive = resolved.presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset.id)}
                title={`${preset.label} — ${preset.description}`}
                className={cn(
                  "flex items-center gap-1.5 px-2 py-1.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer text-left",
                  isActive
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border/60 bg-background/50 text-muted-foreground hover:text-foreground hover:border-border",
                )}
              >
                <span
                  className="w-3 h-3 rounded-full shrink-0 border border-white/20 flex items-center justify-center"
                  style={{ backgroundColor: preset.swatchColor }}
                >
                  {isActive && <Check className="w-2 h-2 text-white" />}
                </span>
                <span className="truncate">{preset.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Border Radius */}
      <div className="space-y-2 pt-2 border-t border-border/60">
        <div className="flex items-center justify-between">
          <Label className="text-[11px] font-semibold flex items-center gap-1.5">
            <SlidersHorizontal className="w-3 h-3 text-primary" />
            <span>Border Radius (--radius)</span>
          </Label>
          <span className="text-[10px] font-mono text-muted-foreground">
            {resolved.radiusRem}rem
          </span>
        </div>
        <div className="grid grid-cols-6 gap-1">
          {STUDIO_RADIUS_PRESETS.map((r) => {
            const isActive = Math.abs(resolved.radiusRem - r.value) < 0.005;
            return (
              <button
                key={r.label}
                type="button"
                onClick={() => onUpdateThemeTokens({ radiusRem: r.value })}
                className={cn(
                  "py-1 rounded border text-[10px] font-mono cursor-pointer transition-colors",
                  isActive
                    ? "bg-primary text-primary-foreground border-primary font-semibold"
                    : "bg-background/50 text-muted-foreground border-border/60 hover:text-foreground",
                )}
                title={`${r.value}rem`}
              >
                {r.value === 0 ? "0" : r.label}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={0}
            max={1.5}
            step={0.0625}
            value={resolved.radiusRem}
            onChange={(e) =>
              onUpdateThemeTokens({ radiusRem: Number(e.target.value) })
            }
            className="flex-1 accent-primary cursor-pointer"
          />
          <LocalInput
            type="number"
            min={0}
            max={2}
            step={0.0625}
            value={resolved.radiusRem}
            onChange={(e) => {
              const num = Number(e.target.value);
              if (Number.isFinite(num)) {
                onUpdateThemeTokens({
                  radiusRem: Math.max(0, Math.min(2, num)),
                });
              }
            }}
            className="w-16 h-6 px-1.5 text-[10px] font-mono bg-background/60"
          />
        </div>
      </div>

      {/* Typography */}
      <div className="space-y-2 pt-2 border-t border-border/60">
        <Label className="text-[11px] font-semibold flex items-center gap-1.5">
          <Type className="w-3 h-3 text-primary" />
          <span>Typography</span>
        </Label>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">Sans (--font-sans)</Label>
            <Select
              value={resolved.fontSans.id}
              onValueChange={(val) => onUpdateThemeTokens({ fontSans: val })}
            >
              <SelectTrigger className="h-7 text-[11px] bg-background/60">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STUDIO_FONT_PRESETS.map((f) => (
                  <SelectItem key={f.id} value={f.id} className="text-xs">
                    {f.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">Mono (--font-mono)</Label>
            <Select
              value={resolved.fontMono.id}
              onValueChange={(val) => onUpdateThemeTokens({ fontMono: val })}
            >
              <SelectTrigger className="h-7 text-[11px] bg-background/60">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STUDIO_MONO_FONT_PRESETS.map((f) => (
                  <SelectItem key={f.id} value={f.id} className="text-xs font-mono">
                    {f.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {/* Color Token Editor (Light vs Dark Token Sets) */}
      <div className="space-y-2.5 pt-2 border-t border-border/60">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-[11px] font-semibold">Color Tokens</Label>
          <div className="flex items-center bg-background/70 border border-border rounded-md p-0.5">
            <button
              type="button"
              onClick={() => handleSelectEditMode("light")}
              className={cn(
                "flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer transition-colors",
                editMode === "light"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Sun className="w-2.5 h-2.5" />
              <span>Light</span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectEditMode("dark")}
              className={cn(
                "flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer transition-colors",
                editMode === "dark"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Moon className="w-2.5 h-2.5" />
              <span>Dark</span>
            </button>
          </div>
        </div>

        {/* Brand & Surface */}
        <div className="space-y-1.5">
          {BRAND_AND_SURFACE_FIELDS.map((field) => (
            <ColorTokenField
              key={`${editMode}-${field.key}`}
              label={field.label}
              value={activeModeTokens[field.key]}
              onChange={(val) => handleTokenColorChange(field.key, val)}
            />
          ))}
        </div>

        {/* Semantic & Interactive Colors */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowSemanticColors((v) => !v)}
            className="w-full flex items-center justify-between py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <span>Semantic &amp; State Colors</span>
            {showSemanticColors ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>
          {showSemanticColors && (
            <div className="space-y-1.5 pt-1.5">
              {SEMANTIC_TOKEN_FIELDS.map((field) => (
                <ColorTokenField
                  key={`${editMode}-${field.key}`}
                  label={field.label}
                  value={activeModeTokens[field.key]}
                  onChange={(val) => handleTokenColorChange(field.key, val)}
                />
              ))}
            </div>
          )}
        </div>

        {/* Sidebar Tokens */}
        <div className="pt-0.5">
          <button
            type="button"
            onClick={() => setShowSidebarColors((v) => !v)}
            className="w-full flex items-center justify-between py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <span>Sidebar Tokens</span>
            {showSidebarColors ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>
          {showSidebarColors && (
            <div className="space-y-1.5 pt-1.5">
              {SIDEBAR_TOKEN_FIELDS.map((field) => (
                <ColorTokenField
                  key={`${editMode}-${field.key}`}
                  label={field.label}
                  value={activeModeTokens[field.key]}
                  onChange={(val) => handleTokenColorChange(field.key, val)}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Generated Tailwind v4 CSS Preview */}
      <div className="pt-2 border-t border-border/60 space-y-1.5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setShowCssOutput((v) => !v)}
            className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
          >
            {showCssOutput ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
            <span>Tailwind v4 CSS Preview</span>
          </button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleCopyCss}
            className="h-6 px-1.5 text-[10px] gap-1 text-muted-foreground hover:text-foreground"
            title="Copy Tailwind v4 globals.css"
          >
            <Copy className="w-3 h-3" />
            <span>Copy</span>
          </Button>
        </div>
        {showCssOutput && (
          <pre className="p-2 rounded-md bg-background/80 border border-border/70 text-[10px] font-mono text-muted-foreground overflow-x-auto max-h-48">
            {generatedGlobalsCss}
          </pre>
        )}
      </div>
    </div>
  );

  if (embedded) {
    return (
      <div className={cn("rounded-xl bg-card border border-border/60 shadow-sm", className)}>
        <div className="px-4 py-3 border-b border-border/60 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Palette className="w-4 h-4 text-primary shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">
                App Theme &amp; Shadcn Tokens
              </div>
              <div className="text-[11px] text-muted-foreground font-mono truncate">
                apps/{appSlug || "web-app"}/app/globals.css · @workspace/ui
              </div>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleReset}
            className="h-7 px-2 text-xs gap-1 text-muted-foreground hover:text-foreground"
            title="Reset theme to defaults"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </Button>
        </div>
        {content}
      </div>
    );
  }

  return (
    <aside
      data-testid="studio-theme-sidebar"
      className={cn(
        "w-72 h-full shrink-0 border-l border-sidebar-border bg-sidebar/95 flex flex-col overflow-hidden select-none",
        className,
      )}
    >
      <div className="px-3 py-2 border-b border-sidebar-border flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="text-xs font-semibold truncate flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5 text-primary shrink-0" />
            <span className="truncate">{appName || "App Theme"}</span>
          </div>
          <div className="text-[10px] text-muted-foreground font-mono truncate">
            apps/{appSlug || "web-app"}/app/globals.css
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-muted-foreground hover:text-foreground shrink-0"
          onClick={handleReset}
          title="Reset theme to Neutral defaults"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </Button>
      </div>
      <ScrollArea className="flex-1 min-h-0">{content}</ScrollArea>
    </aside>
  );
}
