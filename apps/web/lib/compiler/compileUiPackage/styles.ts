import { CompiledFile, ThemeDesignTokens } from "@workspace/canvas/types";
import { formatCssVarsLines, resolveThemeTokens } from "@workspace/canvas";

/**
 * Emits utility helpers and Tailwind v4 theme CSS for `@workspace/ui`.
 */
export function compileUiStyles(themeTokens?: ThemeDesignTokens): CompiledFile[] {
  const files: CompiledFile[] = [];

  // 1. src/lib/utils.ts (cn utility)
  const utilsCode = `import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
`;
  files.push({
    filename: "src/lib/utils.ts",
    language: "typescript",
    content: utilsCode,
  });

  // 2. src/styles/globals.css (Tailwind v4 + Shadcn CSS Variables)
  const resolved = resolveThemeTokens(themeTokens);
  const lightVars = formatCssVarsLines(resolved.light, {
    radiusRem: resolved.radiusRem,
  });
  const darkVars = formatCssVarsLines(resolved.dark);

  const globalsCss = `@import "tailwindcss";
@source "../../../apps/**/*.{ts,tsx}";
@source "../**/*.{ts,tsx}";

@import "tw-animate-css";

@custom-variant dark (&:is(.dark *));

:root {
${lightVars}
}

.dark {
${darkVars}
}

@theme inline {
  --font-sans: var(--font-sans);
  --font-mono: var(--font-mono);
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-ring: var(--ring);
  --color-input: var(--input);
  --color-border: var(--border);
  --color-destructive: var(--destructive);
  --color-destructive-foreground: var(--destructive-foreground);
  --color-accent-foreground: var(--accent-foreground);
  --color-accent: var(--accent);
  --color-muted-foreground: var(--muted-foreground);
  --color-muted: var(--muted);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-secondary: var(--secondary);
  --color-primary-foreground: var(--primary-foreground);
  --color-primary: var(--primary);
  --color-popover-foreground: var(--popover-foreground);
  --color-popover: var(--popover);
  --color-card-foreground: var(--card-foreground);
  --color-card: var(--card);
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
  --color-sidebar-ring: var(--sidebar-ring);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar: var(--sidebar);
}

@layer base {
  * {
    @apply border-border outline-ring/50;
  }
  body {
    @apply bg-background text-foreground;
  }
}

@layer components {
  button,
  [role="button"],
  .cursor-pointer {
    cursor: pointer;
  }
}
`;
  files.push({
    filename: "src/styles/globals.css",
    language: "css",
    content: globalsCss,
  });

  return files;
}
