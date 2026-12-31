import { z } from "zod";
import type {
  StudioChildrenSlotNode,
  StudioComponentNode,
  StudioFrameNode,
  StudioNode,
} from "../types/studio";

export const studioBreakpointSchema = z.enum(["desktop", "tablet", "mobile"]);

export const studioSizingModeSchema = z.enum([
  "fill",
  "hug",
  "fixed",
  "relative",
  "viewport",
]);

export const studioPositionModeSchema = z.enum([
  "relative",
  "absolute",
  "sticky",
  "fixed",
]);

export const studioFrameDisplaySchema = z.enum([
  "stack-v",
  "stack-h",
  "grid",
  "free",
]);

export const studioAlignItemsSchema = z.enum([
  "start",
  "center",
  "end",
  "stretch",
]);

export const studioJustifyContentSchema = z.enum([
  "start",
  "center",
  "end",
  "between",
  "around",
]);

export const studioPaddingSchema = z.object({
  top: z.number(),
  right: z.number(),
  bottom: z.number(),
  left: z.number(),
});

export const studioPinsSchema = z.object({
  top: z.string().optional(),
  right: z.string().optional(),
  bottom: z.string().optional(),
  left: z.string().optional(),
});

export const studioOverflowSchema = z.enum([
  "visible",
  "hidden",
  "auto",
  "scroll",
]);

export const studioBoxLayoutSchema = z.object({
  position: studioPositionModeSchema,
  pins: studioPinsSchema.optional(),
  widthMode: studioSizingModeSchema,
  widthValue: z.string().optional(),
  heightMode: studioSizingModeSchema,
  heightValue: z.string().optional(),
  minWidth: z.string().optional(),
  maxWidth: z.string().optional(),
  minHeight: z.string().optional(),
  maxHeight: z.string().optional(),
  aspectRatio: z.string().optional(),
  zIndex: z.number().optional(),
  overflow: studioOverflowSchema.optional(),
});

export const studioFrameLayoutSchema = z.object({
  display: studioFrameDisplaySchema,
  gap: z.number().optional(),
  wrap: z.boolean().optional(),
  padding: studioPaddingSchema.optional(),
  alignItems: studioAlignItemsSchema.optional(),
  justifyContent: studioJustifyContentSchema.optional(),
  gridColumns: z.number().optional(),
  gridMinColWidthPx: z.number().optional(),
});

export const studioFontSizeSchema = z.enum([
  "xs",
  "sm",
  "base",
  "lg",
  "xl",
  "2xl",
  "3xl",
]);

export const studioTextAlignSchema = z.enum(["left", "center", "right"]);

export const studioNodeLayoutPatchSchema = z.object({
  position: studioPositionModeSchema.optional(),
  pins: studioPinsSchema.optional(),
  widthMode: studioSizingModeSchema.optional(),
  widthValue: z.string().optional(),
  heightMode: studioSizingModeSchema.optional(),
  heightValue: z.string().optional(),
  minWidth: z.string().optional(),
  maxWidth: z.string().optional(),
  minHeight: z.string().optional(),
  maxHeight: z.string().optional(),
  zIndex: z.number().optional(),
  overflow: studioOverflowSchema.optional(),
  display: studioFrameDisplaySchema.optional(),
  gap: z.number().optional(),
  wrap: z.boolean().optional(),
  padding: studioPaddingSchema.optional(),
  alignItems: studioAlignItemsSchema.optional(),
  justifyContent: studioJustifyContentSchema.optional(),
  gridColumns: z.number().optional(),
  hidden: z.boolean().optional(),
  fontSize: studioFontSizeSchema.optional(),
  textAlign: studioTextAlignSchema.optional(),
});

export const studioResponsiveOverridesSchema = z.object({
  tablet: studioNodeLayoutPatchSchema.optional(),
  mobile: studioNodeLayoutPatchSchema.optional(),
});

export const studioRepeatConfigSchema = z.object({
  enabled: z.boolean(),
  arrayStateName: z.string().optional(),
  storeName: z.string().optional(),
  itemAlias: z.string().optional(),
  emptyFallback: z.string().optional(),
});

export const studioBindingSourceSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("static"),
    value: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]),
  }),
  z.object({
    kind: z.literal("state"),
    stateName: z.string(),
    storeName: z.string().optional(),
    sourceType: z.enum(["local", "store"]).optional(),
    fieldPath: z.string().optional(),
  }),
  z.object({
    kind: z.literal("loopItem"),
    itemAlias: z.string(),
    fieldPath: z.string().optional(),
    useIndex: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("route"),
    source: z.enum(["param", "query"]),
    key: z.string(),
  }),
  z.object({
    kind: z.literal("expression"),
    expr: z.string(),
  }),
]);

export const studioCollectionOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  value: z.string(),
  href: z.string().optional(),
  disabled: z.boolean().optional(),
});

export const studioTableColumnConfigSchema = z.object({
  id: z.string(),
  header: z.string(),
  accessorPath: z.string(),
  cellKind: z.enum(["text", "badge", "avatar", "link", "button"]),
  actionId: z.string().optional(),
  actionName: z.string().optional(),
});

export const studioCollectionConfigSchema = z.object({
  optionsMode: z.enum(["static", "dynamic"]).optional(),
  options: z.array(studioCollectionOptionSchema).optional(),
  itemsBinding: studioBindingSourceSchema.optional(),
  labelField: z.string().optional(),
  valueField: z.string().optional(),
  hrefField: z.string().optional(),
  columns: z.array(studioTableColumnConfigSchema).optional(),
  emptyText: z.string().optional(),
});

export const studioEventBindingSchema = z.object({
  event: z.string(),
  targetKind: z.enum(["action", "setter", "navigate", "overlay"]),
  actionId: z.string().optional(),
  actionName: z.string().optional(),
  setterStateName: z.string().optional(),
  setterStoreName: z.string().optional(),
  navigateTo: z.string().optional(),
  overlayNodeId: z.string().optional(),
});

export const containerLayoutConfigSchema = z.object({
  mode: z.enum(["stack", "row", "grid"]),
  gap: z.number().optional(),
  columns: z.number().optional(),
  align: studioAlignItemsSchema.optional(),
  justify: z.enum(["start", "center", "end", "between"]).optional(),
});

export const designStyleConfigSchema = z.object({
  background: z.string().optional(),
  textColor: z.string().optional(),
  borderColor: z.string().optional(),
  borderWidth: z.enum(["0", "1", "2", "4"]).optional(),
  borderRadius: z.string().optional(),
  shadow: z.enum(["none", "sm", "md", "lg"]).optional(),
  padding: z.string().optional(),
  fontSize: studioFontSizeSchema.optional(),
  fontWeight: z.enum(["normal", "medium", "semibold", "bold"]).optional(),
  fontStyle: z.enum(["normal", "italic"]).optional(),
  textDecoration: z.enum(["none", "underline", "line-through"]).optional(),
  textAlign: studioTextAlignSchema.optional(),
  opacity: z.number().optional(),
  customClassName: z.string().optional(),
  containerLayout: containerLayoutConfigSchema.optional(),
});

export const visibilityRuleSchema = z.object({
  mode: z.enum([
    "always",
    "state_truthy",
    "state_falsy",
    "equals",
    "not_equals",
    "expression",
  ]),
  stateName: z.string().optional(),
  storeName: z.string().optional(),
  compareValue: z.string().optional(),
  expression: z.string().optional(),
  studioHidden: z.boolean().optional(),
});

export const motionPresetSchema = z.object({
  preset: z.enum([
    "none",
    "fade",
    "slide-up",
    "slide-down",
    "slide-left",
    "slide-right",
    "scale",
    "hover-lift",
    "spring",
  ]),
  durationMs: z.number().optional(),
  delayMs: z.number().optional(),
  hoverScale: z.number().optional(),
  tapScale: z.number().optional(),
  animatePresence: z.boolean().optional(),
});

export const overlayComponentConfigSchema = z.object({
  triggerLabel: z.string().optional(),
  title: z.string().optional(),
  description: z.string().optional(),
  side: z.enum(["top", "right", "bottom", "left"]).optional(),
  size: z.enum(["sm", "md", "lg", "xl"]).optional(),
});

export const studioInteractionKindSchema = z.enum([
  "flow",
  "overlay",
  "expandable",
  "conditional",
]);

export const studioStackTierSchema = z.enum([
  "flow",
  "sticky",
  "overlay",
  "elevated",
  "toast",
]);

export const studioHtmlTagSchema = z.enum([
  "div",
  "section",
  "header",
  "main",
  "aside",
  "footer",
  "nav",
]);

const studioNodeBaseFields = {
  id: z.string(),
  name: z.string(),
  label: z.string().optional(),
  locked: z.boolean().optional(),
  hidden: z.boolean().optional(),
  linkTo: z.string().optional(),
  repeat: studioRepeatConfigSchema.optional(),
  layout: studioBoxLayoutSchema,
  responsive: studioResponsiveOverridesSchema.optional(),
  style: designStyleConfigSchema.optional(),
  motionPreset: motionPresetSchema.optional(),
  visibilityRule: visibilityRuleSchema.optional(),
  stackTier: studioStackTierSchema.optional(),
  zOrder: z.number().optional(),
  dataset: z.record(z.string(), z.string()).optional(),
};

export const studioChildrenSlotNodeSchema: z.ZodType<StudioChildrenSlotNode> =
  z.object({
    ...studioNodeBaseFields,
    nodeType: z.literal("children-slot"),
    suspenseFallback: z.string().optional(),
    animateRouteTransitions: z.boolean().optional(),
    frameLayout: studioFrameLayoutSchema.optional(),
    renderMode: z.enum(["server", "client"]).optional(),
    htmlTag: studioHtmlTagSchema.optional(),
  });

export const studioComponentNodeSchema: z.ZodType<StudioComponentNode> = z.lazy(
  () =>
    z.object({
      ...studioNodeBaseFields,
      nodeType: z.literal("component"),
      componentType: z.string(),
      variant: z.string().optional(),
      placeholder: z.string().optional(),
      description: z.string().optional(),
      frameLayout: studioFrameLayoutSchema.optional(),
      renderMode: z.enum(["server", "client"]).optional(),
      htmlTag: studioHtmlTagSchema.optional(),
      valueStateName: z.string().optional(),
      valueStateId: z.string().optional(),
      valueSourceType: z.enum(["store", "local"]).optional(),
      valueStoreName: z.string().optional(),
      disabledStateName: z.string().optional(),
      disabledStoreName: z.string().optional(),
      loadingStateName: z.string().optional(),
      loadingStoreName: z.string().optional(),
      triggerEvent: z.string().optional(),
      actionId: z.string().optional(),
      actionName: z.string().optional(),
      propMappings: z.record(z.string(), z.any()).optional(),
      bindings: z.record(z.string(), studioBindingSourceSchema).optional(),
      collectionConfig: studioCollectionConfigSchema.optional(),
      slots: z.record(z.string(), studioFrameNodeSchema).optional(),
      eventBindings: z.record(z.string(), studioEventBindingSchema).optional(),
      interactionKind: studioInteractionKindSchema.optional(),
      overlayConfig: overlayComponentConfigSchema.optional(),
      expandableConfig: z
        .object({
          defaultExpanded: z.boolean().optional(),
          defaultActiveTabId: z.string().optional(),
          items: z
            .array(
              z.object({
                id: z.string(),
                label: z.string(),
                content: z.string().optional(),
                elements: z.array(z.any()).optional(),
              }),
            )
            .optional(),
        })
        .optional(),
      customComponentId: z.string().optional(),
      href: z.string().optional(),
      src: z.string().optional(),
      alt: z.string().optional(),
    }),
);

export const studioFrameNodeSchema: z.ZodType<StudioFrameNode> = z.lazy(() =>
  z.object({
    ...studioNodeBaseFields,
    nodeType: z.literal("frame"),
    frameLayout: studioFrameLayoutSchema,
    children: z.array(studioNodeSchema),
    renderMode: z.enum(["server", "client"]).optional(),
    htmlTag: studioHtmlTagSchema.optional(),
    sectionId: z.string().optional(),
    isGroup: z.boolean().optional(),
    slotKey: z.string().optional(),
    eventBindings: z.record(z.string(), studioEventBindingSchema).optional(),
  }),
);

export const studioNodeSchema: z.ZodType<StudioNode> = z.lazy(() =>
  z.union([
    studioFrameNodeSchema,
    studioComponentNodeSchema,
    studioChildrenSlotNodeSchema,
  ]),
);

export const themeModeTokensSchema = z.object({
  background: z.string().optional(),
  foreground: z.string().optional(),
  card: z.string().optional(),
  cardForeground: z.string().optional(),
  popover: z.string().optional(),
  popoverForeground: z.string().optional(),
  primary: z.string().optional(),
  primaryForeground: z.string().optional(),
  secondary: z.string().optional(),
  secondaryForeground: z.string().optional(),
  muted: z.string().optional(),
  mutedForeground: z.string().optional(),
  accent: z.string().optional(),
  accentForeground: z.string().optional(),
  destructive: z.string().optional(),
  destructiveForeground: z.string().optional(),
  border: z.string().optional(),
  input: z.string().optional(),
  ring: z.string().optional(),
  sidebar: z.string().optional(),
  sidebarForeground: z.string().optional(),
  sidebarPrimary: z.string().optional(),
  sidebarPrimaryForeground: z.string().optional(),
  sidebarAccent: z.string().optional(),
  sidebarAccentForeground: z.string().optional(),
  sidebarBorder: z.string().optional(),
  sidebarRing: z.string().optional(),
});

export const themeDesignTokensSchema = z.object({
  presetId: z.string().optional(),
  primaryColor: z.string().optional(),
  primaryForeground: z.string().optional(),
  backgroundColor: z.string().optional(),
  cardColor: z.string().optional(),
  borderColor: z.string().optional(),
  radiusRem: z.number().optional(),
  fontSans: z.string().optional(),
  fontMono: z.string().optional(),
  darkModeDefault: z.boolean().optional(),
  light: themeModeTokensSchema.optional(),
  dark: themeModeTokensSchema.optional(),
});

export const customStudioComponentPropSchema = z.object({
  name: z.string(),
  type: z.enum(["string", "number", "boolean", "action"]),
  defaultValue: z.string().optional(),
});

export const customStudioComponentSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  mode: z.enum(["prefab", "code"]),
  defaultGrid: z.object({
    colSpan: z.number(),
    rowSpan: z.number(),
  }),
  minCols: z.number().optional(),
  minRows: z.number().optional(),
  elements: z.array(z.any()).optional(),
  style: designStyleConfigSchema.optional(),
  tsxCode: z.string().optional(),
  cssCode: z.string().optional(),
  propsSchema: z.array(customStudioComponentPropSchema).optional(),
  createdAt: z.number().optional(),
  updatedAt: z.number().optional(),
});
