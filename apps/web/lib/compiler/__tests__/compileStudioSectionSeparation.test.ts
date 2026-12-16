import { describe, it, expect } from "vitest";
import { BackendNode } from "@/types/canvas";
import { compileNextjsV16WebClient } from "../webClients/nextjs/v16";

describe("compileStudioSectionSeparation (Code + UI TSX + CSS)", () => {
  it("generates separated Controller (.ts), UI (.tsx), CSS Module (.module.css), and Overlay files for a locked Lego grid section", () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "StudioApp",
        appSlug: "studio-app",
        customComponents: [
          {
            id: "custom-kpi-1",
            name: "RevenueKpi",
            mode: "prefab",
            defaultGrid: { colSpan: 4, rowSpan: 3 },
            style: {
              background: "#111827",
              borderRadius: "lg",
              padding: "4",
            },
            elements: [
              { id: "el-1", name: "Title", elementType: "text", label: "MRR" },
            ],
          },
        ],
      },
    };

    const webPageNode: BackendNode = {
      id: "page-1",
      type: "webPage",
      position: { x: 200, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/studio-demo",
        appSlug: "studio-app",
        studioEnabled: true,
        separateUiAndCode: true,
        sections: [
          {
            id: "sec-hero",
            name: "Hero Board",
            renderMode: "client",
            actions: [
              { id: "act-save", name: "saveDraft", event: "click" },
            ],
            states: [
              { id: "st-title", name: "projectTitle", type: "string", defaultValue: "Demo" },
              { id: "st-banner", name: "showBanner", type: "boolean", defaultValue: true },
            ],
            gridConfig: {
              columns: 12,
              rowUnitPx: 48,
              gapPx: 12,
              minRows: 8,
            },
            componentBindings: [
              {
                id: "comp-input",
                name: "TitleInput",
                componentType: "input",
                label: "Project Title",
                valueStateName: "projectTitle",
                grid: { colStart: 3, colSpan: 4, rowStart: 2, rowSpan: 2 },
                stackTier: "flow",
              },
              {
                id: "comp-alert",
                name: "StatusAlert",
                componentType: "alert",
                label: "Saved",
                grid: { colStart: 3, colSpan: 6, rowStart: 5, rowSpan: 2 },
                stackTier: "elevated",
                zOrder: 3,
                interactionKind: "conditional",
                visibilityRule: {
                  mode: "state_truthy",
                  stateName: "showBanner",
                },
                motionPreset: {
                  preset: "fade",
                  durationMs: 200,
                  animatePresence: true,
                },
              },
              {
                id: "comp-modal",
                name: "CreateModal",
                componentType: "dialog",
                label: "New Item",
                grid: { colStart: 8, colSpan: 3, rowStart: 2, rowSpan: 1 },
                stackTier: "overlay",
                interactionKind: "overlay",
                overlayConfig: {
                  triggerLabel: "Open Modal",
                  title: "Create New Brick",
                },
                elements: [
                  {
                    id: "modal-in-1",
                    name: "ItemName",
                    elementType: "input",
                    label: "Name",
                    grid: { colStart: 1, colSpan: 12, rowStart: 1, rowSpan: 1 },
                  },
                ],
              },
              {
                id: "comp-custom",
                name: "RevenueKpi",
                componentType: "custom",
                customComponentId: "custom-kpi-1",
                grid: { colStart: 1, colSpan: 4, rowStart: 7, rowSpan: 3 },
                actionId: "act-save",
                actionName: "saveDraft",
              },
            ],
          },
        ],
      },
    };

    const result = compileNextjsV16WebClient(
      [webPageNode],
      [],
      [],
      [webAppNode, webPageNode],
      [],
      "StudioProject",
      [],
      "studio-app",
      webAppNode,
    );

    const fileMap = new Map(result.files.map((f) => [f.filename, f.content]));

    const controllerPath = "app/(public)/studio-demo/_components/hero-board/useHeroBoardSectionController.ts";
    const cssPath = "app/(public)/studio-demo/_components/hero-board/HeroBoardSection.module.css";
    const tsxPath = "app/(public)/studio-demo/_components/hero-board/HeroBoardSection.tsx";
    const overlayTsxPath = "app/(public)/studio-demo/_components/hero-board/overlays/CreateModalOverlay.tsx";
    const overlayCssPath = "app/(public)/studio-demo/_components/hero-board/overlays/CreateModalOverlay.module.css";
    const customTsxPath = "components/custom/RevenueKpi/RevenueKpi.tsx";
    const customCssPath = "components/custom/RevenueKpi/RevenueKpi.module.css";

    expect(fileMap.has(controllerPath)).toBe(true);
    expect(fileMap.has(cssPath)).toBe(true);
    expect(fileMap.has(tsxPath)).toBe(true);
    expect(fileMap.has(overlayTsxPath)).toBe(true);
    expect(fileMap.has(overlayCssPath)).toBe(true);
    expect(fileMap.has(customTsxPath)).toBe(true);
    expect(fileMap.has(customCssPath)).toBe(true);

    // 1. Controller has state, visibility, and action handlers — NO JSX
    const controller = fileMap.get(controllerPath)!;
    expect(controller).toContain("useHeroBoardSectionController");
    expect(controller).toContain("useState<string>");
    expect(controller).toContain("showBanner");
    expect(controller).not.toContain("<Input");

    // 2. CSS Module has exact locked Lego grid coordinates & z-index
    const css = fileMap.get(cssPath)!;
    expect(css).toContain("grid-template-columns: repeat(12, minmax(0, 1fr));");
    expect(css).toContain("grid-column: 3 / span 4;");
    expect(css).toContain("grid-row: 2 / span 2;");
    expect(css).toContain("z-index: 13;");
    expect(css).toContain("@media (max-width: 767px)");

    // 3. UI TSX is purely presentational & imports CSS module + controller + framer-motion
    const tsx = fileMap.get(tsxPath)!;
    expect(tsx).toContain('import styles from "./HeroBoardSection.module.css";');
    expect(tsx).toContain('import { useHeroBoardSectionController');
    expect(tsx).toContain("AnimatePresence");
    expect(tsx).toContain("ctrl.visibility.comp_alert");
    expect(tsx).not.toContain("useState<");

    // 4. package.json includes framer-motion
    const pkg = fileMap.get("package.json")!;
    expect(pkg).toContain('"framer-motion"');
  });
});
