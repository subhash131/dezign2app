import type { ThemeDesignTokens, ThemeModeTokens } from "../types/web-app";

export type ResolvedThemeModeTokens = Required<ThemeModeTokens>;

export interface StudioThemePreset {
  id: string;
  label: string;
  description: string;
  swatchColor: string;
  defaultRadiusRem: number;
  light: ResolvedThemeModeTokens;
  dark: ResolvedThemeModeTokens;
}

export interface StudioFontPreset {
  id: string;
  label: string;
  cssFamily: string;
  nextFontName: string | null;
  weights?: string[];
}

export const STUDIO_RADIUS_PRESETS: ReadonlyArray<{
  label: string;
  value: number;
}> = [
  { label: "None", value: 0 },
  { label: "SM", value: 0.375 },
  { label: "MD", value: 0.5 },
  { label: "Default", value: 0.625 },
  { label: "LG", value: 0.75 },
  { label: "XL", value: 1 },
];

export const STUDIO_FONT_PRESETS: ReadonlyArray<StudioFontPreset> = [
  {
    id: "inter",
    label: "Inter",
    cssFamily: 'var(--font-sans), "Inter", ui-sans-serif, system-ui, sans-serif',
    nextFontName: "Inter",
  },
  {
    id: "geist",
    label: "Geist",
    cssFamily: 'var(--font-sans), "Geist", ui-sans-serif, system-ui, sans-serif',
    nextFontName: "Geist",
  },
  {
    id: "plus-jakarta-sans",
    label: "Plus Jakarta Sans",
    cssFamily:
      'var(--font-sans), "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
    nextFontName: "Plus_Jakarta_Sans",
  },
  {
    id: "dm-sans",
    label: "DM Sans",
    cssFamily: 'var(--font-sans), "DM Sans", ui-sans-serif, system-ui, sans-serif',
    nextFontName: "DM_Sans",
  },
  {
    id: "space-grotesk",
    label: "Space Grotesk",
    cssFamily:
      'var(--font-sans), "Space Grotesk", ui-sans-serif, system-ui, sans-serif',
    nextFontName: "Space_Grotesk",
  },
  {
    id: "ibm-plex-sans",
    label: "IBM Plex Sans",
    cssFamily:
      'var(--font-sans), "IBM Plex Sans", ui-sans-serif, system-ui, sans-serif',
    nextFontName: "IBM_Plex_Sans",
    weights: ["400", "500", "600", "700"],
  },
  {
    id: "system",
    label: "System UI",
    cssFamily: "ui-sans-serif, system-ui, -apple-system, sans-serif",
    nextFontName: null,
  },
];

export const STUDIO_MONO_FONT_PRESETS: ReadonlyArray<StudioFontPreset> = [
  {
    id: "geist-mono",
    label: "Geist Mono",
    cssFamily: 'var(--font-mono), "Geist Mono", ui-monospace, monospace',
    nextFontName: "Geist_Mono",
  },
  {
    id: "jetbrains-mono",
    label: "JetBrains Mono",
    cssFamily: 'var(--font-mono), "JetBrains Mono", ui-monospace, monospace',
    nextFontName: "JetBrains_Mono",
  },
  {
    id: "ibm-plex-mono",
    label: "IBM Plex Mono",
    cssFamily: 'var(--font-mono), "IBM Plex Mono", ui-monospace, monospace',
    nextFontName: "IBM_Plex_Mono",
    weights: ["400", "500", "600"],
  },
  {
    id: "system-mono",
    label: "System Mono",
    cssFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    nextFontName: null,
  },
];

const BASE_LIGHT_TOKENS: ResolvedThemeModeTokens = {
  background: "oklch(1 0 0)",
  foreground: "oklch(0.141 0.005 285.823)",
  card: "oklch(1 0 0)",
  cardForeground: "oklch(0.141 0.005 285.823)",
  popover: "oklch(1 0 0)",
  popoverForeground: "oklch(0.141 0.005 285.823)",
  primary: "oklch(0.21 0.006 285.885)",
  primaryForeground: "oklch(0.985 0 0)",
  secondary: "oklch(0.967 0.001 286.375)",
  secondaryForeground: "oklch(0.21 0.006 285.885)",
  muted: "oklch(0.967 0.001 286.375)",
  mutedForeground: "oklch(0.552 0.016 285.938)",
  accent: "oklch(0.967 0.001 286.375)",
  accentForeground: "oklch(0.21 0.006 285.885)",
  destructive: "oklch(0.577 0.245 27.325)",
  destructiveForeground: "oklch(0.985 0 0)",
  border: "oklch(0.92 0.004 286.32)",
  input: "oklch(0.92 0.004 286.32)",
  ring: "oklch(0.705 0.015 286.067)",
  sidebar: "oklch(0.985 0 0)",
  sidebarForeground: "oklch(0.141 0.005 285.823)",
  sidebarPrimary: "oklch(0.21 0.006 285.885)",
  sidebarPrimaryForeground: "oklch(0.985 0 0)",
  sidebarAccent: "oklch(0.967 0.001 286.375)",
  sidebarAccentForeground: "oklch(0.21 0.006 285.885)",
  sidebarBorder: "oklch(0.92 0.004 286.32)",
  sidebarRing: "oklch(0.705 0.015 286.067)",
};

const BASE_DARK_TOKENS: ResolvedThemeModeTokens = {
  background: "oklch(0.141 0.005 285.823)",
  foreground: "oklch(0.985 0 0)",
  card: "oklch(0.21 0.006 285.885)",
  cardForeground: "oklch(0.985 0 0)",
  popover: "oklch(0.21 0.006 285.885)",
  popoverForeground: "oklch(0.985 0 0)",
  primary: "oklch(0.92 0.004 286.32)",
  primaryForeground: "oklch(0.21 0.006 285.885)",
  secondary: "oklch(0.274 0.006 286.033)",
  secondaryForeground: "oklch(0.985 0 0)",
  muted: "oklch(0.274 0.006 286.033)",
  mutedForeground: "oklch(0.705 0.015 286.067)",
  accent: "oklch(0.274 0.006 286.033)",
  accentForeground: "oklch(0.985 0 0)",
  destructive: "oklch(0.704 0.191 22.216)",
  destructiveForeground: "oklch(0.985 0 0)",
  border: "oklch(1 0 0 / 10%)",
  input: "oklch(1 0 0 / 15%)",
  ring: "oklch(0.552 0.016 285.938)",
  sidebar: "oklch(0.21 0.006 285.885)",
  sidebarForeground: "oklch(0.985 0 0)",
  sidebarPrimary: "oklch(0.488 0.243 264.376)",
  sidebarPrimaryForeground: "oklch(0.985 0 0)",
  sidebarAccent: "oklch(0.274 0.006 286.033)",
  sidebarAccentForeground: "oklch(0.985 0 0)",
  sidebarBorder: "oklch(1 0 0 / 10%)",
  sidebarRing: "oklch(0.552 0.016 285.938)",
};

function makeColorThemePreset(params: {
  id: string;
  label: string;
  description: string;
  swatchColor: string;
  lightPrimary: string;
  lightPrimaryFg?: string;
  lightRing?: string;
  darkPrimary: string;
  darkPrimaryFg?: string;
  darkRing?: string;
  lightAccent?: string;
  darkAccent?: string;
  lightBg?: string;
  darkBg?: string;
  lightCard?: string;
  darkCard?: string;
  lightBorder?: string;
  darkBorder?: string;
  defaultRadiusRem?: number;
}): StudioThemePreset {
  const lightPrimaryFg = params.lightPrimaryFg ?? "oklch(0.985 0 0)";
  const darkPrimaryFg = params.darkPrimaryFg ?? "oklch(0.985 0 0)";
  return {
    id: params.id,
    label: params.label,
    description: params.description,
    swatchColor: params.swatchColor,
    defaultRadiusRem: params.defaultRadiusRem ?? 0.625,
    light: {
      ...BASE_LIGHT_TOKENS,
      ...(params.lightBg ? { background: params.lightBg } : {}),
      ...(params.lightCard ? { card: params.lightCard, popover: params.lightCard } : {}),
      ...(params.lightBorder ? { border: params.lightBorder, input: params.lightBorder } : {}),
      primary: params.lightPrimary,
      primaryForeground: lightPrimaryFg,
      ring: params.lightRing ?? params.lightPrimary,
      sidebarPrimary: params.lightPrimary,
      sidebarPrimaryForeground: lightPrimaryFg,
      ...(params.lightAccent ? { accent: params.lightAccent } : {}),
    },
    dark: {
      ...BASE_DARK_TOKENS,
      ...(params.darkBg ? { background: params.darkBg } : {}),
      ...(params.darkCard ? { card: params.darkCard, popover: params.darkCard } : {}),
      ...(params.darkBorder ? { border: params.darkBorder, input: params.darkBorder } : {}),
      primary: params.darkPrimary,
      primaryForeground: darkPrimaryFg,
      ring: params.darkRing ?? params.darkPrimary,
      sidebarPrimary: params.darkPrimary,
      sidebarPrimaryForeground: darkPrimaryFg,
      ...(params.darkAccent ? { accent: params.darkAccent } : {}),
    },
  };
}

export const STUDIO_THEME_PRESETS: ReadonlyArray<StudioThemePreset> = [
  {
    id: "neutral",
    label: "Neutral",
    description: "Default Shadcn monochrome",
    swatchColor: "#18181b",
    defaultRadiusRem: 0.625,
    light: BASE_LIGHT_TOKENS,
    dark: BASE_DARK_TOKENS,
  },
  makeColorThemePreset({
    id: "slate",
    label: "Slate",
    description: "Cool slate surfaces",
    swatchColor: "#334155",
    lightPrimary: "oklch(0.208 0.042 265.755)",
    lightRing: "oklch(0.704 0.04 256.788)",
    lightBg: "oklch(1 0 0)",
    lightBorder: "oklch(0.929 0.013 255.508)",
    darkPrimary: "oklch(0.929 0.013 255.508)",
    darkPrimaryFg: "oklch(0.208 0.042 265.755)",
    darkBg: "oklch(0.129 0.042 264.695)",
    darkCard: "oklch(0.208 0.042 265.755)",
    darkRing: "oklch(0.551 0.027 264.364)",
  }),
  makeColorThemePreset({
    id: "stone",
    label: "Stone",
    description: "Warm editorial stone",
    swatchColor: "#44403c",
    lightPrimary: "oklch(0.216 0.006 56.043)",
    lightRing: "oklch(0.709 0.01 56.259)",
    lightBorder: "oklch(0.923 0.003 48.717)",
    darkPrimary: "oklch(0.923 0.003 48.717)",
    darkPrimaryFg: "oklch(0.216 0.006 56.043)",
    darkBg: "oklch(0.147 0.004 49.25)",
    darkCard: "oklch(0.216 0.006 56.043)",
    darkRing: "oklch(0.553 0.013 58.071)",
  }),
  makeColorThemePreset({
    id: "blue",
    label: "Ocean Blue",
    description: "Crisp SaaS blue accent",
    swatchColor: "#2563eb",
    lightPrimary: "oklch(0.546 0.245 262.881)",
    lightPrimaryFg: "oklch(0.985 0 0)",
    darkPrimary: "oklch(0.623 0.214 259.815)",
    darkPrimaryFg: "oklch(0.985 0 0)",
  }),
  makeColorThemePreset({
    id: "indigo",
    label: "Indigo",
    description: "Linear-inspired indigo",
    swatchColor: "#4f46e5",
    lightPrimary: "oklch(0.511 0.262 276.966)",
    lightPrimaryFg: "oklch(0.985 0 0)",
    darkPrimary: "oklch(0.585 0.233 277.117)",
    darkPrimaryFg: "oklch(0.985 0 0)",
  }),
  makeColorThemePreset({
    id: "violet",
    label: "Violet",
    description: "Vibrant studio violet",
    swatchColor: "#7c3aed",
    lightPrimary: "oklch(0.541 0.281 293.009)",
    lightPrimaryFg: "oklch(0.985 0 0)",
    darkPrimary: "oklch(0.606 0.25 292.717)",
    darkPrimaryFg: "oklch(0.985 0 0)",
  }),
  makeColorThemePreset({
    id: "emerald",
    label: "Emerald",
    description: "Fresh fintech green",
    swatchColor: "#059669",
    lightPrimary: "oklch(0.596 0.145 163.225)",
    lightPrimaryFg: "oklch(0.985 0 0)",
    darkPrimary: "oklch(0.696 0.17 162.48)",
    darkPrimaryFg: "oklch(0.145 0.03 163)",
  }),
  makeColorThemePreset({
    id: "rose",
    label: "Rose",
    description: "Modern coral rose",
    swatchColor: "#e11d48",
    lightPrimary: "oklch(0.586 0.253 17.585)",
    lightPrimaryFg: "oklch(0.985 0 0)",
    darkPrimary: "oklch(0.645 0.246 16.439)",
    darkPrimaryFg: "oklch(0.985 0 0)",
  }),
  makeColorThemePreset({
    id: "amber",
    label: "Amber",
    description: "Warm golden orange",
    swatchColor: "#d97706",
    lightPrimary: "oklch(0.666 0.179 58.318)",
    lightPrimaryFg: "oklch(0.985 0 0)",
    darkPrimary: "oklch(0.769 0.188 70.08)",
    darkPrimaryFg: "oklch(0.18 0.03 58)",
  }),
];

export function getThemePresetById(presetId?: string): StudioThemePreset {
  return (
    STUDIO_THEME_PRESETS.find((p) => p.id === presetId) ??
    STUDIO_THEME_PRESETS[0]!
  );
}

export function getFontPresetById(fontId?: string): StudioFontPreset {
  if (!fontId) return STUDIO_FONT_PRESETS[0]!;
  return (
    STUDIO_FONT_PRESETS.find(
      (f) => f.id === fontId || f.label.toLowerCase() === fontId.toLowerCase(),
    ) ?? {
      id: fontId,
      label: fontId,
      cssFamily: fontId,
      nextFontName: null,
    }
  );
}

export function getMonoFontPresetById(fontId?: string): StudioFontPreset {
  if (!fontId) return STUDIO_MONO_FONT_PRESETS[0]!;
  return (
    STUDIO_MONO_FONT_PRESETS.find(
      (f) => f.id === fontId || f.label.toLowerCase() === fontId.toLowerCase(),
    ) ?? {
      id: fontId,
      label: fontId,
      cssFamily: fontId,
      nextFontName: null,
    }
  );
}

export interface ResolvedThemeTokens {
  presetId: string;
  radiusRem: number;
  fontSans: StudioFontPreset;
  fontMono: StudioFontPreset;
  darkModeDefault: boolean;
  light: ResolvedThemeModeTokens;
  dark: ResolvedThemeModeTokens;
}

export function resolveThemeTokens(
  tokens?: ThemeDesignTokens,
): ResolvedThemeTokens {
  const preset = getThemePresetById(tokens?.presetId);
  const radiusRem =
    typeof tokens?.radiusRem === "number" && Number.isFinite(tokens.radiusRem)
      ? Math.max(0, Math.min(2, tokens.radiusRem))
      : preset.defaultRadiusRem;

  // Backwards compatibility for top-level shorthand tokens
  const legacyLightOverrides: ThemeModeTokens = {
    ...(tokens?.primaryColor ? { primary: tokens.primaryColor } : {}),
    ...(tokens?.primaryForeground
      ? { primaryForeground: tokens.primaryForeground }
      : {}),
    ...(tokens?.backgroundColor ? { background: tokens.backgroundColor } : {}),
    ...(tokens?.cardColor
      ? { card: tokens.cardColor, popover: tokens.cardColor }
      : {}),
    ...(tokens?.borderColor
      ? { border: tokens.borderColor, input: tokens.borderColor }
      : {}),
  };

  const light: ResolvedThemeModeTokens = {
    ...preset.light,
    ...legacyLightOverrides,
    ...(tokens?.light ?? {}),
  };

  const dark: ResolvedThemeModeTokens = {
    ...preset.dark,
    ...(tokens?.dark ?? {}),
  };

  return {
    presetId: preset.id,
    radiusRem,
    fontSans: getFontPresetById(tokens?.fontSans),
    fontMono: getMonoFontPresetById(tokens?.fontMono),
    darkModeDefault: tokens?.darkModeDefault ?? true,
    light,
    dark,
  };
}

const TOKEN_TO_CSS_VAR: ReadonlyArray<
  [keyof ResolvedThemeModeTokens, string]
> = [
  ["background", "--background"],
  ["foreground", "--foreground"],
  ["card", "--card"],
  ["cardForeground", "--card-foreground"],
  ["popover", "--popover"],
  ["popoverForeground", "--popover-foreground"],
  ["primary", "--primary"],
  ["primaryForeground", "--primary-foreground"],
  ["secondary", "--secondary"],
  ["secondaryForeground", "--secondary-foreground"],
  ["muted", "--muted"],
  ["mutedForeground", "--muted-foreground"],
  ["accent", "--accent"],
  ["accentForeground", "--accent-foreground"],
  ["destructive", "--destructive"],
  ["destructiveForeground", "--destructive-foreground"],
  ["border", "--border"],
  ["input", "--input"],
  ["ring", "--ring"],
  ["sidebar", "--sidebar"],
  ["sidebarForeground", "--sidebar-foreground"],
  ["sidebarPrimary", "--sidebar-primary"],
  ["sidebarPrimaryForeground", "--sidebar-primary-foreground"],
  ["sidebarAccent", "--sidebar-accent"],
  ["sidebarAccentForeground", "--sidebar-accent-foreground"],
  ["sidebarBorder", "--sidebar-border"],
  ["sidebarRing", "--sidebar-ring"],
];

export function formatCssVarsLines(
  modeTokens: ResolvedThemeModeTokens,
  options?: { radiusRem?: number; indent?: string },
): string {
  const indent = options?.indent ?? "  ";
  const lines = TOKEN_TO_CSS_VAR.map(
    ([key, cssVar]) => `${indent}${cssVar}: ${modeTokens[key]};`,
  );
  if (options?.radiusRem !== undefined) {
    lines.push(`${indent}--radius: ${options.radiusRem}rem;`);
  }
  return lines.join("\n");
}

/**
 * Builds runtime CSS custom properties for live preview inside Studio artboards and portals.
 */
export function buildThemePreviewCssVars(
  tokens: ThemeDesignTokens | undefined,
  isDark: boolean,
): Record<string, string> {
  const resolved = resolveThemeTokens(tokens);
  const modeTokens = isDark ? resolved.dark : resolved.light;
  const vars: Record<string, string> = {};

  for (const [key, cssVar] of TOKEN_TO_CSS_VAR) {
    vars[cssVar] = modeTokens[key];
  }

  const r = resolved.radiusRem;
  vars["--radius"] = `${r}rem`;
  vars["--radius-sm"] = `calc(${r}rem - 4px)`;
  vars["--radius-md"] = `calc(${r}rem - 2px)`;
  vars["--radius-lg"] = `${r}rem`;
  vars["--radius-xl"] = `calc(${r}rem + 4px)`;

  if (resolved.fontSans.id !== "inter" || tokens?.fontSans) {
    const cleanSans = resolved.fontSans.cssFamily.replace(
      /^var\(--font-sans\),\s*/,
      "",
    );
    vars["--font-sans"] = cleanSans;
    vars["fontFamily"] = cleanSans;
  }
  if (tokens?.fontMono) {
    vars["--font-mono"] = resolved.fontMono.cssFamily.replace(
      /^var\(--font-mono\),\s*/,
      "",
    );
  }

  return vars;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function linearToSrgb(c: number): number {
  const clamped = Math.max(0, Math.min(1, c));
  return clamped <= 0.0031308
    ? 12.92 * clamped
    : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
}

/**
 * Best-effort conversion of Hex / RGB / OKLCH CSS color strings into #rrggbb
 * for native <input type="color"> pickers.
 */
export function cssColorToHex(input?: string, fallback = "#000000"): string {
  if (!input) return fallback;
  const trimmed = input.trim();

  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1]!;
    const g = trimmed[2]!;
    const b = trimmed[3]!;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }

  const rgbMatch = trimmed.match(
    /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i,
  );
  if (rgbMatch) {
    const toHex = (v: number) => clampByte(v).toString(16).padStart(2, "0");
    return `#${toHex(Number(rgbMatch[1]))}${toHex(Number(rgbMatch[2]))}${toHex(Number(rgbMatch[3]))}`;
  }

  const oklchMatch = trimmed.match(
    /^oklch\(\s*([\d.]+%?)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/i,
  );
  if (oklchMatch) {
    const rawL = oklchMatch[1]!;
    const L = rawL.endsWith("%") ? parseFloat(rawL) / 100 : parseFloat(rawL);
    const C = parseFloat(oklchMatch[2]!);
    const H = (parseFloat(oklchMatch[3]!) * Math.PI) / 180;
    const a = C * Math.cos(H);
    const b = C * Math.sin(H);

    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.291485548 * b;

    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;

    const rLin = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

    const toHex = (c: number) =>
      clampByte(linearToSrgb(c) * 255)
        .toString(16)
        .padStart(2, "0");
    return `#${toHex(rLin)}${toHex(gLin)}${toHex(bLin)}`;
  }

  return fallback;
}
