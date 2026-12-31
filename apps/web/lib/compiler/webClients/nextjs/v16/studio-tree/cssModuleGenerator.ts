import {
  CompiledFile,
  DesignStyleConfig,
  StudioBoxLayout,
  StudioFrameLayout,
  StudioFrameNode,
  StudioNode,
  StudioNodeLayoutPatch,
  applyFrozenSidebarPosition,
  getDefaultUnitForSizingMode,
  isSidebarStudioNode,
  normalizeCssLength,
  resolveBorderRadiusCss,
  resolveNodeBinding,
  resolveStackTierZIndex,
  stripSidebarFrozenPositionFromPatch,
} from "@workspace/canvas";
import { toSafeCssIdent } from "./utils";

const FONT_SIZE_MAP: Record<string, string> = {
  xs: "0.75rem",
  sm: "0.875rem",
  base: "1rem",
  lg: "1.125rem",
  xl: "1.25rem",
  "2xl": "1.5rem",
  "3xl": "1.875rem",
};

const FONT_WEIGHT_MAP: Record<string, string> = {
  normal: "400",
  medium: "500",
  semibold: "600",
  bold: "700",
};

const SHADOW_MAP: Record<string, string> = {
  none: "none",
  sm: "0 1px 2px 0 rgb(0 0 0 / 0.05)",
  md: "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
  lg: "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)",
};

export function buildStyleTokenCssDeclarations(style?: DesignStyleConfig): string[] {
  if (!style) return [];
  const rules: string[] = [];
  if (style.background) rules.push(`  background-color: ${style.background};`);
  if (style.textColor) rules.push(`  color: ${style.textColor};`);
  if (style.borderColor || style.borderWidth) {
    const bw = style.borderWidth ? `${style.borderWidth}px` : "1px";
    const bc = style.borderColor || "var(--border)";
    rules.push(`  border: ${bw} solid ${bc};`);
  }
  const resolvedRadius = resolveBorderRadiusCss(style.borderRadius);
  if (resolvedRadius) {
    rules.push(`  border-radius: ${resolvedRadius};`);
  }
  if (style.shadow && SHADOW_MAP[style.shadow]) {
    rules.push(`  box-shadow: ${SHADOW_MAP[style.shadow]};`);
  }
  if (style.padding) {
    const px = /^\d+$/.test(style.padding.trim())
      ? `${Number(style.padding) * 4}px`
      : style.padding;
    rules.push(`  padding: ${px};`);
  }
  if (style.fontSize && FONT_SIZE_MAP[style.fontSize]) {
    rules.push(`  font-size: ${FONT_SIZE_MAP[style.fontSize]};`);
  }
  if (style.fontWeight && FONT_WEIGHT_MAP[style.fontWeight]) {
    rules.push(`  font-weight: ${FONT_WEIGHT_MAP[style.fontWeight]};`);
  }
  if (style.fontStyle) {
    rules.push(`  font-style: ${style.fontStyle};`);
  }
  if (style.textDecoration) {
    rules.push(`  text-decoration: ${style.textDecoration};`);
  }
  if (style.textAlign) {
    rules.push(`  text-align: ${style.textAlign};`);
  }
  if (style.opacity !== undefined && style.opacity >= 0 && style.opacity <= 1) {
    rules.push(`  opacity: ${style.opacity};`);
  }
  return rules;
}

function mapJustify(j?: string): string {
  switch (j) {
    case "center":
      return "center";
    case "end":
      return "flex-end";
    case "between":
      return "space-between";
    case "around":
      return "space-around";
    case "start":
    default:
      return "flex-start";
  }
}

function mapAlign(a?: string): string {
  switch (a) {
    case "center":
      return "center";
    case "end":
      return "flex-end";
    case "start":
      return "flex-start";
    case "stretch":
    default:
      return "stretch";
  }
}

function buildBoxCssDeclarations(
  box: Partial<StudioBoxLayout>,
  parentDisplay?: StudioFrameLayout["display"],
  stackTierZ?: number,
  isRoot: boolean = false,
): string[] {
  const decls: string[] = [];
  if (box.position) {
    decls.push(`  position: ${box.position};`);
  }
  if (box.pins && (box.position === "absolute" || box.position === "sticky" || box.position === "fixed")) {
    if (box.pins.top !== undefined) decls.push(`  top: ${normalizeCssLength(box.pins.top) ?? box.pins.top};`);
    if (box.pins.right !== undefined) decls.push(`  right: ${normalizeCssLength(box.pins.right) ?? box.pins.right};`);
    if (box.pins.bottom !== undefined) decls.push(`  bottom: ${normalizeCssLength(box.pins.bottom) ?? box.pins.bottom};`);
    if (box.pins.left !== undefined) decls.push(`  left: ${normalizeCssLength(box.pins.left) ?? box.pins.left};`);
  }

  if (box.widthMode === "fill") {
    if (parentDisplay === "stack-h") {
      decls.push(`  flex: 1 1 0%;`, `  min-width: 0;`);
    } else {
      decls.push(`  width: 100%;`, `  min-width: 0;`);
    }
  } else if (box.widthMode === "hug") {
    decls.push(`  width: fit-content;`);
    if (parentDisplay === "stack-h") decls.push(`  flex-shrink: 0;`);
  } else if (
    box.widthMode === "fixed" ||
    box.widthMode === "relative" ||
    box.widthMode === "viewport"
  ) {
    const fallbackWidth = box.widthMode === "viewport" ? "100vw" : "auto";
    const resolvedWidth =
      normalizeCssLength(
        box.widthValue,
        getDefaultUnitForSizingMode(box.widthMode, "width"),
      ) || fallbackWidth;
    decls.push(`  width: ${resolvedWidth};`);
    if (parentDisplay === "stack-h") decls.push(`  flex-shrink: 0;`);
  }

  if (box.heightMode === "fill") {
    if (parentDisplay === "stack-v") {
      if (isRoot && (!box.overflow || box.overflow === "visible")) {
        decls.push(`  flex: 1 0 auto;`);
      } else {
        decls.push(`  flex: 1 1 0%;`, `  min-height: 0;`);
      }
    } else {
      decls.push(`  height: 100%;`);
    }
  } else if (box.heightMode === "hug") {
    decls.push(`  height: auto;`);
  } else if (
    box.heightMode === "fixed" ||
    box.heightMode === "relative" ||
    box.heightMode === "viewport"
  ) {
    const fallbackHeight = box.heightMode === "viewport" ? "100vh" : "auto";
    const resolvedHeight =
      normalizeCssLength(
        box.heightValue,
        getDefaultUnitForSizingMode(box.heightMode, "height"),
      ) || fallbackHeight;
    decls.push(`  height: ${resolvedHeight};`);
    if (parentDisplay === "stack-v") decls.push(`  flex-shrink: 0;`);
  }

  if (box.minWidth) decls.push(`  min-width: ${normalizeCssLength(box.minWidth) ?? box.minWidth};`);
  if (box.maxWidth) decls.push(`  max-width: ${normalizeCssLength(box.maxWidth) ?? box.maxWidth};`, `  margin-inline: auto;`);
  if (box.minHeight) decls.push(`  min-height: ${normalizeCssLength(box.minHeight) ?? box.minHeight};`);
  if (box.maxHeight) decls.push(`  max-height: ${normalizeCssLength(box.maxHeight) ?? box.maxHeight};`);
  if (box.aspectRatio) decls.push(`  aspect-ratio: ${box.aspectRatio};`);
  if (box.overflow) decls.push(`  overflow: ${box.overflow};`);

  const effectiveZ = box.zIndex ?? stackTierZ ?? 0;
  if (effectiveZ > 0) {
    decls.push(`  z-index: ${effectiveZ};`);
  }

  return decls;
}

function buildFrameCssDeclarations(fl: Partial<StudioFrameLayout>): string[] {
  const decls: string[] = [];
  if (fl.display === "grid") {
    decls.push(
      `  display: grid;`,
      `  grid-template-columns: repeat(${fl.gridColumns ?? 2}, minmax(0, 1fr));`,
    );
  } else if (fl.display === "free") {
    decls.push(`  position: relative;`);
  } else if (fl.display === "stack-h" || fl.display === "stack-v") {
    decls.push(
      `  display: flex;`,
      `  flex-direction: ${fl.display === "stack-h" ? "row" : "column"};`,
      ...(fl.wrap ? [`  flex-wrap: wrap;`] : [`  flex-wrap: nowrap;`]),
    );
  }
  if (fl.gap !== undefined && fl.display !== "free") {
    decls.push(`  gap: ${fl.gap}px;`);
  }
  if (fl.alignItems && fl.display !== "free") {
    decls.push(`  align-items: ${mapAlign(fl.alignItems)};`);
  }
  if (fl.justifyContent && fl.display !== "free") {
    decls.push(`  justify-content: ${mapJustify(fl.justifyContent)};`);
  }
  if (fl.padding) {
    decls.push(
      `  padding: ${fl.padding.top}px ${fl.padding.right}px ${fl.padding.bottom}px ${fl.padding.left}px;`,
    );
  }
  return decls;
}

function buildResponsivePatchDeclarations(
  patch: StudioNodeLayoutPatch,
  parentDisplay?: StudioFrameLayout["display"],
): string[] {
  const decls: string[] = [];
  if (patch.hidden === true) {
    decls.push(`    display: none !important;`);
    return decls;
  }
  const boxDecls = buildBoxCssDeclarations(patch, parentDisplay).map((l) => `  ${l}`);
  const frameDecls = buildFrameCssDeclarations(patch).map((l) => `  ${l}`);
  decls.push(...boxDecls, ...frameDecls);
  if (patch.fontSize && FONT_SIZE_MAP[patch.fontSize]) {
    decls.push(`    font-size: ${FONT_SIZE_MAP[patch.fontSize]};`);
  }
  if (patch.textAlign) {
    decls.push(`    text-align: ${patch.textAlign};`);
  }
  return decls;
}

function buildButtonStyleDecls(
  box: Partial<StudioBoxLayout>,
  style?: DesignStyleConfig,
): string[] {
  const decls: string[] = [];
  if (style?.padding && box.heightMode === "hug") {
    decls.push(`  height: auto;`);
  } else if (
    box.heightMode === "fixed" ||
    box.heightMode === "fill" ||
    box.heightMode === "relative" ||
    box.heightMode === "viewport"
  ) {
    decls.push(`  height: 100%;`);
  } else if (box.heightMode === "hug") {
    decls.push(`  height: 1.75rem;`);
  }
  if (
    box.widthMode === "fixed" ||
    box.widthMode === "fill" ||
    box.widthMode === "relative" ||
    box.widthMode === "viewport"
  ) {
    decls.push(`  width: 100%;`);
  } else if (box.widthMode === "hug") {
    decls.push(`  width: auto;`);
  }
  const align = style?.textAlign;
  if (align === "left") {
    decls.push(`  justify-content: flex-start;`);
  } else if (align === "center") {
    decls.push(`  justify-content: center;`);
  } else if (align === "right") {
    decls.push(`  justify-content: flex-end;`);
  }
  return decls;
}

export function hasButtonStyleTokens(node: StudioNode): boolean {
  if (node.nodeType !== "component" || node.componentType !== "button") return false;
  if (buildStyleTokenCssDeclarations(node.style).length > 0) return true;
  if (
    (node.layout.widthMode && node.layout.widthMode !== "hug") ||
    (node.layout.heightMode && node.layout.heightMode !== "hug")
  ) {
    return true;
  }
  return Boolean(
    node.responsive?.tablet?.fontSize ||
      node.responsive?.tablet?.textAlign ||
      node.responsive?.tablet?.widthMode ||
      node.responsive?.tablet?.heightMode ||
      node.responsive?.mobile?.fontSize ||
      node.responsive?.mobile?.textAlign ||
      node.responsive?.mobile?.widthMode ||
      node.responsive?.mobile?.heightMode,
  );
}

/**
 * Generates `<CompName>.module.css` containing base, tablet, and mobile CSS rules
 * for every node in the studio tree.
 */
export function generateStudioCssModule(
  rootFrame: StudioFrameNode,
  outputDir: string,
  compName: string,
): CompiledFile {
  const cssBaseRules: string[] = [];
  const tabletMediaRules: string[] = [];
  const mobileMediaRules: string[] = [];

  const emitCssRecursive = (
    node: StudioNode,
    parentDisplay?: StudioFrameLayout["display"],
    isRoot: boolean = false,
  ) => {
    const safeId = toSafeCssIdent(node.id);
    const className = `node_${safeId}`;
    const stackZ = resolveStackTierZIndex(node.stackTier, node.zOrder);
    const isSidebar = isSidebarStudioNode(node);
    const resolvedBoxLayout = isSidebar
      ? applyFrozenSidebarPosition(node.layout)
      : node.layout;
    const boxDecls = buildBoxCssDeclarations(
      resolvedBoxLayout,
      parentDisplay,
      stackZ,
      isRoot,
    );
    if (isSidebar && resolvedBoxLayout.widthMode !== "fill") {
      const sideBinding = resolveNodeBinding(node, "sidebarSide");
      const rawSide =
        sideBinding?.kind === "static"
          ? String(sideBinding.value ?? "")
          : node.propMappings?.sidebarSide || "left";
      if (rawSide === "right") {
        if (
          resolvedBoxLayout.position === "absolute" ||
          resolvedBoxLayout.position === "fixed"
        ) {
          if (
            resolvedBoxLayout.pins?.left === undefined &&
            resolvedBoxLayout.pins?.right === undefined
          ) {
            boxDecls.push(`  right: 0px;`);
          }
        } else {
          boxDecls.push(`  margin-left: auto;`);
          if (resolvedBoxLayout.maxWidth) {
            boxDecls.push(`  margin-right: 0;`);
          }
          if (parentDisplay === "stack-v" || !parentDisplay) {
            boxDecls.push(`  align-self: flex-end;`);
          } else if (parentDisplay === "grid") {
            boxDecls.push(`  justify-self: end;`);
          }
        }
      }
    }
    const frameDecls =
      node.nodeType === "frame"
        ? buildFrameCssDeclarations(node.frameLayout)
        : node.nodeType === "children-slot"
          ? node.frameLayout
            ? [
                ...buildFrameCssDeclarations(node.frameLayout),
                ...(node.layout.heightMode === "fill" ? [`  min-height: 0;`] : []),
              ]
            : [`  display: flex;`, `  flex-direction: column;`, `  min-height: 0;`]
          : node.frameLayout
            ? buildFrameCssDeclarations(node.frameLayout)
            : [];
    const styleDecls = buildStyleTokenCssDeclarations(node.style);
    if (
      node.nodeType === "component" &&
      node.componentType === "text" &&
      !node.style?.fontSize &&
      (node.responsive?.tablet?.fontSize || node.responsive?.mobile?.fontSize)
    ) {
      styleDecls.push(
        `  font-size: ${node.variant === "heading" ? "1.25rem" : "0.875rem"};`,
      );
    }
    const isButtonNode =
      node.nodeType === "component" && node.componentType === "button";

    cssBaseRules.push(
      [
        `.${className} {`,
        ...boxDecls,
        ...(isButtonNode ? [] : styleDecls),
        ...frameDecls,
        ...(node.hidden ? [`  display: none;`] : []),
        `}`,
      ].join("\n"),
    );

    if (isButtonNode) {
      const hasNonDefaultBtnBox =
        (resolvedBoxLayout.widthMode && resolvedBoxLayout.widthMode !== "hug") ||
        (resolvedBoxLayout.heightMode && resolvedBoxLayout.heightMode !== "hug");
      if (styleDecls.length > 0 || hasNonDefaultBtnBox) {
        const btnExtraDecls = buildButtonStyleDecls(
          {
            widthMode:
              resolvedBoxLayout.widthMode && resolvedBoxLayout.widthMode !== "hug"
                ? resolvedBoxLayout.widthMode
                : undefined,
            heightMode:
              resolvedBoxLayout.heightMode && resolvedBoxLayout.heightMode !== "hug"
                ? resolvedBoxLayout.heightMode
                : resolvedBoxLayout.heightMode === "hug" && node.style?.padding
                  ? "hug"
                  : undefined,
          },
          node.style,
        );
        cssBaseRules.push(
          [
            `.${className}_btn {`,
            ...btnExtraDecls,
            ...styleDecls,
            `}`,
          ].join("\n"),
        );
      }
    }

    const emitResponsiveRule = (
      mediaRules: string[],
      rawPatch: StudioNodeLayoutPatch | undefined,
    ) => {
      const patch = isSidebar
        ? stripSidebarFrozenPositionFromPatch(rawPatch)
        : rawPatch;
      if (!patch) return;
      if (isButtonNode) {
        const { fontSize, textAlign, ...boxAndFramePatch } = patch;
        const boxDeclsResponsive = buildResponsivePatchDeclarations(
          boxAndFramePatch,
          parentDisplay,
        );
        if (boxDeclsResponsive.length > 0) {
          mediaRules.push(`  .${className} {`, ...boxDeclsResponsive, `  }`);
        }
        const btnRespDecls: string[] = buildButtonStyleDecls(
          {
            widthMode: patch.widthMode,
            heightMode: patch.heightMode,
          },
          {
            ...(node.style?.padding ? { padding: node.style.padding } : {}),
            ...(textAlign ? { textAlign } : {}),
          },
        ).map((l) => `  ${l}`);
        if (fontSize && FONT_SIZE_MAP[fontSize]) {
          btnRespDecls.push(`    font-size: ${FONT_SIZE_MAP[fontSize]};`);
        }
        if (textAlign) {
          btnRespDecls.push(`    text-align: ${textAlign};`);
        }
        if (btnRespDecls.length > 0) {
          mediaRules.push(`  .${className}_btn {`, ...btnRespDecls, `  }`);
        }
        return;
      }
      const rDecls = buildResponsivePatchDeclarations(patch, parentDisplay);
      if (rDecls.length > 0) {
        mediaRules.push(`  .${className} {`, ...rDecls, `  }`);
      }
    };

    emitResponsiveRule(tabletMediaRules, node.responsive?.tablet);
    emitResponsiveRule(mobileMediaRules, node.responsive?.mobile);

    if (node.nodeType === "frame") {
      node.children.forEach((child) => emitCssRecursive(child, node.frameLayout.display));
    } else if (node.nodeType === "component" && node.slots) {
      Object.values(node.slots).forEach((slotFrame) =>
        emitCssRecursive(slotFrame, slotFrame.frameLayout.display),
      );
    }
  };

  emitCssRecursive(rootFrame, "stack-v", true);

  const cssBlocks = [
    cssBaseRules.join("\n\n"),
    tabletMediaRules.length > 0
      ? `@media (max-width: 1023px) {\n${tabletMediaRules.join("\n")}\n}`
      : "",
    mobileMediaRules.length > 0
      ? `@media (max-width: 767px) {\n${mobileMediaRules.join("\n")}\n}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    filename: `${outputDir}/${compName}.module.css`,
    language: "css",
    content: `${cssBlocks}\n`,
  };
}
