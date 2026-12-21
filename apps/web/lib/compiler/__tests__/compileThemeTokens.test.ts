import { describe, expect, it } from "vitest";
import {
  buildThemePreviewCssVars,
  cssColorToHex,
  resolveThemeTokens,
} from "@workspace/canvas";
import type { BackendEdge, BackendNode } from "@/types/canvas";
import { compileMonorepo, compileUiStyles } from "../index";

describe("App Theme Tokens & Tailwind v4 Monorepo Compilation", () => {
  it("applies preset, light/dark tokens, radius, and fonts to @workspace/ui globals.css", () => {
    const styles = compileUiStyles({
      presetId: "indigo",
      radiusRem: 0.875,
      light: {
        primary: "#4338ca",
        background: "#fafafa",
      },
      dark: {
        primary: "#818cf8",
        card: "#111827",
      },
    });
    const globalsCss =
      styles.find((f) => f.filename === "src/styles/globals.css")?.content ?? "";
    expect(globalsCss).toContain("--primary: #4338ca;");
    expect(globalsCss).toContain("--background: #fafafa;");
    expect(globalsCss).toContain("--radius: 0.875rem;");
    expect(globalsCss).toContain("--primary: #818cf8;");
    expect(globalsCss).toContain("--card: #111827;");
    expect(globalsCss).toContain("--font-sans: var(--font-sans);");
  });

  it("compiles per-app Tailwind v4 theme overrides and Google fonts across multi-app monorepos", () => {
    const storefrontApp: BackendNode = {
      id: "webapp-store",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Storefront",
        appSlug: "storefront",
        themeTokens: {
          presetId: "blue",
          radiusRem: 0.5,
          fontSans: "inter",
          darkModeDefault: false,
          light: { primary: "#2563eb" },
        },
      },
    };
    const storefrontPage: BackendNode = {
      id: "page-home",
      type: "webPage",
      position: { x: 250, y: 0 },
      fractionalIndex: "a1",
      data: { label: "/", route: "/" },
    };
    const adminApp: BackendNode = {
      id: "webapp-admin",
      type: "webApp",
      position: { x: 0, y: 300 },
      fractionalIndex: "a2",
      data: {
        label: "Admin",
        appSlug: "admin",
        themeTokens: {
          presetId: "emerald",
          radiusRem: 0.75,
          fontSans: "space-grotesk",
          darkModeDefault: true,
          dark: { primary: "#10b981" },
        },
      },
    };
    const adminPage: BackendNode = {
      id: "page-admin",
      type: "webPage",
      position: { x: 250, y: 300 },
      fractionalIndex: "a3",
      data: { label: "/dashboard", route: "/dashboard" },
    };
    const edges: BackendEdge[] = [
      {
        id: "e1",
        source: "webapp-store",
        target: "page-home",
        type: "uses" as BackendEdge["type"],
        fractionalIndex: "a0",
      },
      {
        id: "e2",
        source: "webapp-admin",
        target: "page-admin",
        type: "uses" as BackendEdge["type"],
        fractionalIndex: "a1",
      },
    ];

    const result = compileMonorepo(
      [storefrontApp, storefrontPage, adminApp, adminPage],
      [],
      [],
      edges,
      [],
      "MultiThemeMonorepo",
    );

    const storeCss =
      result.files.find((f) => f.filename === "apps/storefront/app/globals.css")
        ?.content ?? "";
    const storeLayout =
      result.files.find((f) => f.filename === "apps/storefront/app/layout.tsx")
        ?.content ?? "";
    const adminCss =
      result.files.find((f) => f.filename === "apps/admin/app/globals.css")
        ?.content ?? "";
    const adminLayout =
      result.files.find((f) => f.filename === "apps/admin/app/layout.tsx")
        ?.content ?? "";

    expect(storeCss).toContain('@import "@workspace/ui/globals.css";');
    expect(storeCss).toContain("--primary: #2563eb;");
    expect(storeCss).toContain("--radius: 0.5rem;");
    expect(storeLayout).toContain('import "./globals.css";');
    expect(storeLayout).toContain('import { Inter } from "next/font/google";');
    expect(storeLayout).not.toContain('className="dark"');

    expect(adminCss).toContain('@import "@workspace/ui/globals.css";');
    expect(adminCss).toContain("--primary: #10b981;");
    expect(adminCss).toContain("--radius: 0.75rem;");
    expect(adminLayout).toContain('import "./globals.css";');
    expect(adminLayout).toContain(
      'import { Space_Grotesk } from "next/font/google";',
    );
    expect(adminLayout).toContain("dark");
  });

  it("resolves live preview CSS vars and converts oklch/hex colors cleanly", () => {
    const resolved = resolveThemeTokens({
      presetId: "rose",
      radiusRem: 0.375,
      primaryColor: "#e11d48",
    });
    expect(resolved.light.primary).toBe("#e11d48");
    expect(resolved.radiusRem).toBe(0.375);

    const lightVars = buildThemePreviewCssVars(
      { presetId: "blue", radiusRem: 0.75 },
      false,
    );
    expect(lightVars["--radius"]).toBe("0.75rem");
    expect(lightVars["--radius-lg"]).toBe("0.75rem");
    expect(lightVars["--primary"]).toContain("oklch(");

    expect(cssColorToHex("#336699")).toBe("#336699");
    expect(cssColorToHex("oklch(1 0 0)")).toBe("#ffffff");
    expect(cssColorToHex("oklch(0 0 0)")).toBe("#000000");
  });
});
