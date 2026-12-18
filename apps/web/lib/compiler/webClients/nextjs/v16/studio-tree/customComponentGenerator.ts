import { CompiledFile, CustomStudioComponent, DesignStyleConfig } from "@workspace/canvas";
import { buildStyleTokenCssDeclarations } from "./cssModuleGenerator";
import { toPascalCase } from "./utils";

function buildContainerCssDeclarations(style?: DesignStyleConfig): string[] {
  const layout = style?.containerLayout;
  if (!layout) {
    return [
      "  display: flex;",
      "  flex-direction: column;",
      "  gap: 8px;",
      "  height: 100%;",
    ];
  }
  const gapPx = `${layout.gap ?? 8}px`;
  if (layout.mode === "grid") {
    return [
      "  display: grid;",
      `  grid-template-columns: repeat(${layout.columns ?? 2}, minmax(0, 1fr));`,
      `  gap: ${gapPx};`,
      "  height: 100%;",
    ];
  }
  return [
    "  display: flex;",
    `  flex-direction: ${layout.mode === "row" ? "row" : "column"};`,
    `  gap: ${gapPx};`,
    ...(layout.align ? [`  align-items: ${layout.align};`] : []),
    ...(layout.justify
      ? [`  justify-content: ${layout.justify === "between" ? "space-between" : layout.justify};`]
      : []),
    "  height: 100%;",
  ];
}

/**
 * Generates separated TSX + CSS Module files for project-level Custom Components.
 */
export function generateCustomStudioComponentFiles(
  customComponents: CustomStudioComponent[] = [],
): CompiledFile[] {
  const files: CompiledFile[] = [];
  for (const comp of customComponents) {
    const compName = toPascalCase(comp.name || "CustomBrick");
    const dir = `components/custom/${compName}`;

    if (comp.mode === "code" && comp.tsxCode?.trim()) {
      files.push({
        filename: `${dir}/${compName}.tsx`,
        language: "typescript",
        content: comp.tsxCode,
      });
      if (comp.cssCode?.trim()) {
        files.push({
          filename: `${dir}/${compName}.module.css`,
          language: "css",
          content: comp.cssCode,
        });
      }
      files.push({
        filename: `${dir}/index.ts`,
        language: "typescript",
        content: `export * from "./${compName}";\n`,
      });
      continue;
    }

    const styleDecls = buildStyleTokenCssDeclarations(comp.style);
    const containerDecls = buildContainerCssDeclarations(comp.style);
    const cssContent = `.root {\n${styleDecls.join("\n")}\n${containerDecls.join("\n")}\n}\n`;
    const childrenJsx = (comp.elements || [])
      .map((el) => `<div key="${el.id}" className="text-xs">${el.label || el.name || el.elementType}</div>`)
      .join("\n      ");

    const tsxContent = `"use client";

import React from "react";
import styles from "./${compName}.module.css";

export interface ${compName}Props {
  onAction?: () => void;
}

export function ${compName}({ onAction }: ${compName}Props) {
  return (
    <div className={styles.root} onClick={onAction}>
      ${childrenJsx || `<span>${compName}</span>`}
    </div>
  );
}
`;

    files.push(
      {
        filename: `${dir}/${compName}.module.css`,
        language: "css",
        content: cssContent,
      },
      {
        filename: `${dir}/${compName}.tsx`,
        language: "typescript",
        content: tsxContent,
      },
      {
        filename: `${dir}/index.ts`,
        language: "typescript",
        content: `export * from "./${compName}";\n`,
      },
    );
  }
  return files;
}
