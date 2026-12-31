import { v } from "convex/values";

export const studioSizingModeValidator = v.union(
  v.literal("fill"),
  v.literal("hug"),
  v.literal("fixed"),
  v.literal("relative"),
  v.literal("viewport"),
);

export const studioPositionModeValidator = v.union(
  v.literal("relative"),
  v.literal("absolute"),
  v.literal("sticky"),
  v.literal("fixed"),
);

export const studioFrameDisplayValidator = v.union(
  v.literal("stack-v"),
  v.literal("stack-h"),
  v.literal("grid"),
  v.literal("free"),
);

export const studioAlignItemsValidator = v.union(
  v.literal("start"),
  v.literal("center"),
  v.literal("end"),
  v.literal("stretch"),
);

export const studioJustifyContentValidator = v.union(
  v.literal("start"),
  v.literal("center"),
  v.literal("end"),
  v.literal("between"),
  v.literal("around"),
);

export const studioPaddingValidator = v.object({
  top: v.number(),
  right: v.number(),
  bottom: v.number(),
  left: v.number(),
});

export const studioPinsValidator = v.object({
  top: v.optional(v.string()),
  right: v.optional(v.string()),
  bottom: v.optional(v.string()),
  left: v.optional(v.string()),
});

export const studioOverflowValidator = v.union(
  v.literal("visible"),
  v.literal("hidden"),
  v.literal("auto"),
  v.literal("scroll"),
);

export const studioBoxLayoutValidator = v.object({
  position: studioPositionModeValidator,
  pins: v.optional(studioPinsValidator),
  widthMode: studioSizingModeValidator,
  widthValue: v.optional(v.string()),
  heightMode: studioSizingModeValidator,
  heightValue: v.optional(v.string()),
  minWidth: v.optional(v.string()),
  maxWidth: v.optional(v.string()),
  minHeight: v.optional(v.string()),
  maxHeight: v.optional(v.string()),
  aspectRatio: v.optional(v.string()),
  zIndex: v.optional(v.number()),
  overflow: v.optional(studioOverflowValidator),
});

export const studioFrameLayoutValidator = v.object({
  display: studioFrameDisplayValidator,
  gap: v.optional(v.number()),
  wrap: v.optional(v.boolean()),
  padding: v.optional(studioPaddingValidator),
  alignItems: v.optional(studioAlignItemsValidator),
  justifyContent: v.optional(studioJustifyContentValidator),
  gridColumns: v.optional(v.number()),
  gridMinColWidthPx: v.optional(v.number()),
});

export const studioFontSizeValidator = v.union(
  v.literal("xs"),
  v.literal("sm"),
  v.literal("base"),
  v.literal("lg"),
  v.literal("xl"),
  v.literal("2xl"),
  v.literal("3xl"),
);

export const studioTextAlignValidator = v.union(
  v.literal("left"),
  v.literal("center"),
  v.literal("right"),
);

export const studioNodeLayoutPatchValidator = v.object({
  position: v.optional(studioPositionModeValidator),
  pins: v.optional(studioPinsValidator),
  widthMode: v.optional(studioSizingModeValidator),
  widthValue: v.optional(v.string()),
  heightMode: v.optional(studioSizingModeValidator),
  heightValue: v.optional(v.string()),
  minWidth: v.optional(v.string()),
  maxWidth: v.optional(v.string()),
  minHeight: v.optional(v.string()),
  maxHeight: v.optional(v.string()),
  zIndex: v.optional(v.number()),
  overflow: v.optional(studioOverflowValidator),
  display: v.optional(studioFrameDisplayValidator),
  gap: v.optional(v.number()),
  wrap: v.optional(v.boolean()),
  padding: v.optional(studioPaddingValidator),
  alignItems: v.optional(studioAlignItemsValidator),
  justifyContent: v.optional(studioJustifyContentValidator),
  gridColumns: v.optional(v.number()),
  hidden: v.optional(v.boolean()),
  fontSize: v.optional(studioFontSizeValidator),
  textAlign: v.optional(studioTextAlignValidator),
});

export const studioResponsiveOverridesValidator = v.object({
  tablet: v.optional(studioNodeLayoutPatchValidator),
  mobile: v.optional(studioNodeLayoutPatchValidator),
});

export const studioRepeatConfigValidator = v.object({
  enabled: v.boolean(),
  arrayStateName: v.optional(v.string()),
  storeName: v.optional(v.string()),
  itemAlias: v.optional(v.string()),
  keyField: v.optional(v.string()),
  emptyFallback: v.optional(v.string()),
});

export const studioBindingSourceValidator = v.union(
  v.object({
    kind: v.literal("static"),
    value: v.union(v.string(), v.number(), v.boolean(), v.array(v.string())),
  }),
  v.object({
    kind: v.literal("state"),
    stateName: v.string(),
    storeName: v.optional(v.string()),
    sourceType: v.optional(v.union(v.literal("local"), v.literal("store"))),
    fieldPath: v.optional(v.string()),
  }),
  v.object({
    kind: v.literal("loopItem"),
    itemAlias: v.string(),
    fieldPath: v.optional(v.string()),
    useIndex: v.optional(v.boolean()),
  }),
  v.object({
    kind: v.literal("route"),
    source: v.union(v.literal("param"), v.literal("query")),
    key: v.string(),
  }),
  v.object({
    kind: v.literal("expression"),
    expr: v.string(),
  }),
);

export const studioCollectionOptionValidator = v.object({
  id: v.string(),
  label: v.string(),
  value: v.string(),
  href: v.optional(v.string()),
  disabled: v.optional(v.boolean()),
});

export const studioTableColumnConfigValidator = v.object({
  id: v.string(),
  header: v.string(),
  accessorPath: v.string(),
  cellKind: v.union(
    v.literal("text"),
    v.literal("badge"),
    v.literal("avatar"),
    v.literal("link"),
    v.literal("button"),
  ),
  actionId: v.optional(v.string()),
  actionName: v.optional(v.string()),
});

export const studioCollectionConfigValidator = v.object({
  optionsMode: v.optional(v.union(v.literal("static"), v.literal("dynamic"))),
  options: v.optional(v.array(studioCollectionOptionValidator)),
  itemsBinding: v.optional(studioBindingSourceValidator),
  labelField: v.optional(v.string()),
  valueField: v.optional(v.string()),
  hrefField: v.optional(v.string()),
  columns: v.optional(v.array(studioTableColumnConfigValidator)),
  emptyText: v.optional(v.string()),
});

export const studioEventBindingValidator = v.object({
  event: v.string(),
  targetKind: v.union(
    v.literal("action"),
    v.literal("setter"),
    v.literal("navigate"),
    v.literal("overlay"),
  ),
  actionId: v.optional(v.string()),
  actionName: v.optional(v.string()),
  setterStateName: v.optional(v.string()),
  setterStoreName: v.optional(v.string()),
  navigateTo: v.optional(v.string()),
  overlayNodeId: v.optional(v.string()),
});

export const containerLayoutConfigValidator = v.object({
  mode: v.union(v.literal("stack"), v.literal("row"), v.literal("grid")),
  gap: v.optional(v.number()),
  columns: v.optional(v.number()),
  align: v.optional(studioAlignItemsValidator),
  justify: v.optional(
    v.union(v.literal("start"), v.literal("center"), v.literal("end"), v.literal("between")),
  ),
});

export const designStyleConfigValidator = v.object({
  background: v.optional(v.string()),
  textColor: v.optional(v.string()),
  borderColor: v.optional(v.string()),
  borderWidth: v.optional(
    v.union(v.literal("0"), v.literal("1"), v.literal("2"), v.literal("4")),
  ),
  borderRadius: v.optional(v.string()),
  shadow: v.optional(
    v.union(v.literal("none"), v.literal("sm"), v.literal("md"), v.literal("lg")),
  ),
  padding: v.optional(v.string()),
  fontSize: v.optional(studioFontSizeValidator),
  fontWeight: v.optional(
    v.union(
      v.literal("normal"),
      v.literal("medium"),
      v.literal("semibold"),
      v.literal("bold"),
    ),
  ),
  fontStyle: v.optional(v.union(v.literal("normal"), v.literal("italic"))),
  textDecoration: v.optional(
    v.union(v.literal("none"), v.literal("underline"), v.literal("line-through")),
  ),
  textAlign: v.optional(studioTextAlignValidator),
  opacity: v.optional(v.number()),
  customClassName: v.optional(v.string()),
  containerLayout: v.optional(containerLayoutConfigValidator),
});

export const visibilityRuleValidator = v.object({
  mode: v.union(
    v.literal("always"),
    v.literal("state_truthy"),
    v.literal("state_falsy"),
    v.literal("equals"),
    v.literal("not_equals"),
    v.literal("expression"),
  ),
  stateName: v.optional(v.string()),
  storeName: v.optional(v.string()),
  compareValue: v.optional(v.string()),
  expression: v.optional(v.string()),
  studioHidden: v.optional(v.boolean()),
});

export const motionPresetValidator = v.object({
  preset: v.union(
    v.literal("none"),
    v.literal("fade"),
    v.literal("slide-up"),
    v.literal("slide-down"),
    v.literal("slide-left"),
    v.literal("slide-right"),
    v.literal("scale"),
    v.literal("hover-lift"),
    v.literal("spring"),
  ),
  durationMs: v.optional(v.number()),
  delayMs: v.optional(v.number()),
  hoverScale: v.optional(v.number()),
  tapScale: v.optional(v.number()),
  animatePresence: v.optional(v.boolean()),
});

export const overlayComponentConfigValidator = v.object({
  triggerLabel: v.optional(v.string()),
  title: v.optional(v.string()),
  description: v.optional(v.string()),
  side: v.optional(
    v.union(v.literal("top"), v.literal("right"), v.literal("bottom"), v.literal("left")),
  ),
  size: v.optional(v.union(v.literal("sm"), v.literal("md"), v.literal("lg"), v.literal("xl"))),
});

export const componentElementBindingValidator = v.object({
  id: v.string(),
  name: v.string(),
  elementType: v.string(),
  label: v.optional(v.string()),
  placeholder: v.optional(v.string()),
  variant: v.optional(v.string()),
  valueStateName: v.optional(v.string()),
  valueSourceType: v.optional(v.union(v.literal("store"), v.literal("local"))),
  valueStoreName: v.optional(v.string()),
  actionId: v.optional(v.string()),
  actionName: v.optional(v.string()),
  triggerEvent: v.optional(v.string()),
  disabledStateName: v.optional(v.string()),
  disabledStoreName: v.optional(v.string()),
  style: v.optional(designStyleConfigValidator),
});

export const expandableItemConfigValidator = v.object({
  id: v.string(),
  label: v.string(),
  content: v.optional(v.string()),
  elements: v.optional(v.array(componentElementBindingValidator)),
});

export const expandableComponentConfigValidator = v.object({
  defaultExpanded: v.optional(v.boolean()),
  defaultActiveTabId: v.optional(v.string()),
  items: v.optional(v.array(expandableItemConfigValidator)),
});

export const sidebarStaticItemParamValidator = v.object({
  name: v.string(),
  value: v.string(),
  mode: v.optional(
    v.union(
      v.literal("static"),
      v.literal("store_var"),
      v.literal("route_param"),
      v.literal("query_param"),
    ),
  ),
  storeName: v.optional(v.string()),
  storeId: v.optional(v.string()),
  storeVar: v.optional(v.string()),
  sourceParamName: v.optional(v.string()),
});

export const sidebarStaticItemQueryParamValidator = v.object({
  id: v.string(),
  key: v.string(),
  value: v.string(),
  mode: v.optional(
    v.union(
      v.literal("static"),
      v.literal("store_var"),
      v.literal("route_param"),
      v.literal("query_param"),
    ),
  ),
  storeName: v.optional(v.string()),
  storeId: v.optional(v.string()),
  storeVar: v.optional(v.string()),
  sourceParamName: v.optional(v.string()),
});

export const sidebarSubItemValidator = v.object({
  id: v.string(),
  name: v.string(),
  link: v.optional(v.string()),
  icon: v.optional(v.string()),
});

export const sidebarStaticItemValidator = v.object({
  id: v.string(),
  name: v.string(),
  link: v.optional(v.string()),
  icon: v.optional(v.string()),
  badge: v.optional(v.string()),
  isActive: v.optional(v.boolean()),
  itemType: v.optional(v.union(v.literal("link"), v.literal("action"))),
  actionId: v.optional(v.string()),
  actionName: v.optional(v.string()),
  triggerEvent: v.optional(v.string()),
  targetPageId: v.optional(v.string()),
  subItems: v.optional(v.array(sidebarSubItemValidator)),
  pathParams: v.optional(v.array(sidebarStaticItemParamValidator)),
  queryParams: v.optional(v.array(sidebarStaticItemQueryParamValidator)),
});

export const sidebarGroupActionConfigValidator = v.object({
  title: v.optional(v.string()),
  icon: v.optional(v.string()),
  actionId: v.optional(v.string()),
  actionName: v.optional(v.string()),
});

export const sidebarGroupConfigValidator = v.object({
  id: v.string(),
  label: v.optional(v.string()),
  mode: v.optional(v.union(v.literal("static"), v.literal("dynamic"))),
  items: v.optional(v.array(sidebarStaticItemValidator)),
  navBinding: v.optional(v.string()),
  navStoreId: v.optional(v.string()),
  navStoreName: v.optional(v.string()),
  action: v.optional(sidebarGroupActionConfigValidator),
  labelField: v.optional(v.string()),
  labelMode: v.optional(v.union(v.literal("field"), v.literal("inline"))),
  linkPattern: v.optional(v.string()),
  linkMode: v.optional(v.union(v.literal("field"), v.literal("inline"))),
  keyField: v.optional(v.string()),
  keyMode: v.optional(v.union(v.literal("field"), v.literal("inline"))),
  iconField: v.optional(v.string()),
  iconMode: v.optional(v.union(v.literal("field"), v.literal("inline"))),
});

export const componentPropMappingsValidator = v.object({
  inputType: v.optional(
    v.union(
      v.literal("text"),
      v.literal("number"),
      v.literal("password"),
      v.literal("email"),
      v.literal("tel"),
      v.literal("url"),
      v.literal("date"),
      v.literal("search"),
    ),
  ),
  readOnlyMode: v.optional(
    v.union(v.literal("static"), v.literal("state_binding"), v.literal("expression")),
  ),
  readOnly: v.optional(v.boolean()),
  readOnlyBinding: v.optional(v.string()),
  readOnlyInverted: v.optional(v.boolean()),
  readOnlyExpression: v.optional(v.string()),
  readOnlyStoreId: v.optional(v.string()),
  readOnlyStoreName: v.optional(v.string()),

  disabledMode: v.optional(
    v.union(v.literal("static"), v.literal("state_binding"), v.literal("expression")),
  ),
  disabled: v.optional(v.boolean()),
  disabledBinding: v.optional(v.string()),
  disabledInverted: v.optional(v.boolean()),
  disabledExpression: v.optional(v.string()),
  disabledStoreId: v.optional(v.string()),
  disabledStoreName: v.optional(v.string()),

  valueBinding: v.optional(v.string()),
  valueMode: v.optional(
    v.union(v.literal("store_var"), v.literal("inline"), v.literal("expression")),
  ),
  valueStoreId: v.optional(v.string()),
  valueStoreName: v.optional(v.string()),
  defaultValue: v.optional(v.union(v.string(), v.number())),

  checkedBinding: v.optional(v.string()),
  checkedStoreId: v.optional(v.string()),
  checkedStoreName: v.optional(v.string()),
  checkedMode: v.optional(
    v.union(v.literal("store_var"), v.literal("inline"), v.literal("expression")),
  ),

  hasLabel: v.optional(v.boolean()),
  labelBinding: v.optional(v.string()),
  labelMode: v.optional(
    v.union(v.literal("store_var"), v.literal("inline"), v.literal("expression")),
  ),
  labelStoreId: v.optional(v.string()),
  labelStoreName: v.optional(v.string()),
  placeholder: v.optional(v.string()),
  placeholderMode: v.optional(
    v.union(v.literal("store_var"), v.literal("inline"), v.literal("expression")),
  ),
  placeholderStoreId: v.optional(v.string()),
  placeholderStoreName: v.optional(v.string()),

  cardValueBinding: v.optional(v.string()),
  cardValueStoreId: v.optional(v.string()),
  cardValueStoreName: v.optional(v.string()),
  cardValueMode: v.optional(
    v.union(v.literal("store_var"), v.literal("inline"), v.literal("expression")),
  ),
  progressValueBinding: v.optional(v.string()),
  progressValueStoreId: v.optional(v.string()),
  progressValueStoreName: v.optional(v.string()),
  progressValueMode: v.optional(
    v.union(v.literal("store_var"), v.literal("inline"), v.literal("expression")),
  ),

  onChangeMode: v.optional(
    v.union(v.literal("two_way"), v.literal("action"), v.literal("custom")),
  ),
  targetSetterName: v.optional(v.string()),
  onChangeActionId: v.optional(v.string()),
  customOnChange: v.optional(v.string()),

  debounceUpdate: v.optional(v.boolean()),
  debounceMs: v.optional(v.number()),
  commitOnEnter: v.optional(v.boolean()),
  commitOnBlur: v.optional(v.boolean()),

  clearable: v.optional(v.boolean()),
  autoFocus: v.optional(v.boolean()),
  autoComplete: v.optional(v.string()),
  maxLength: v.optional(v.number()),

  titleBinding: v.optional(v.string()),
  titleMode: v.optional(
    v.union(v.literal("store_var"), v.literal("inline"), v.literal("expression")),
  ),
  titleStoreId: v.optional(v.string()),
  titleStoreName: v.optional(v.string()),
  descriptionBinding: v.optional(v.string()),
  descriptionMode: v.optional(
    v.union(v.literal("store_var"), v.literal("inline"), v.literal("expression")),
  ),
  descriptionStoreId: v.optional(v.string()),
  descriptionStoreName: v.optional(v.string()),

  buttonSize: v.optional(
    v.union(v.literal("default"), v.literal("sm"), v.literal("lg"), v.literal("icon")),
  ),
  icon: v.optional(v.string()),
  iconPosition: v.optional(v.union(v.literal("left"), v.literal("right"))),
  iconSize: v.optional(v.number()),
  iconStrokeWidth: v.optional(v.number()),
  max: v.optional(v.number()),
  showPercent: v.optional(v.boolean()),

  alertTitle: v.optional(v.string()),
  alertTitleMode: v.optional(
    v.union(v.literal("store_var"), v.literal("inline"), v.literal("expression")),
  ),
  alertTitleStoreId: v.optional(v.string()),
  alertTitleStoreName: v.optional(v.string()),

  avatarFallback: v.optional(v.string()),
  avatarFallbackMode: v.optional(
    v.union(v.literal("store_var"), v.literal("inline"), v.literal("expression")),
  ),
  avatarFallbackStoreId: v.optional(v.string()),
  avatarFallbackStoreName: v.optional(v.string()),
  avatarSrc: v.optional(v.string()),
  avatarSrcMode: v.optional(
    v.union(v.literal("store_var"), v.literal("inline"), v.literal("expression")),
  ),
  avatarSrcStoreId: v.optional(v.string()),
  avatarSrcStoreName: v.optional(v.string()),

  skeletonWidth: v.optional(v.string()),
  skeletonHeight: v.optional(v.string()),

  orientation: v.optional(v.union(v.literal("horizontal"), v.literal("vertical"))),
  decorative: v.optional(v.boolean()),

  value: v.optional(v.string()),
  variant: v.optional(v.string()),
  defaultOpen: v.optional(v.boolean()),
  selectionMode: v.optional(v.union(v.literal("single"), v.literal("multiple"))),
  collapsible: v.optional(v.boolean()),
  selectSize: v.optional(v.union(v.literal("sm"), v.literal("default"))),
  alignItemWithTrigger: v.optional(v.boolean()),
  invalid: v.optional(v.boolean()),
  defaultChecked: v.optional(v.boolean()),
  switchSize: v.optional(v.union(v.literal("sm"), v.literal("default"))),
  multiple: v.optional(v.boolean()),
  autoHighlight: v.optional(v.boolean()),
  showClear: v.optional(v.boolean()),
  addonAlign: v.optional(
    v.union(
      v.literal("inline-start"),
      v.literal("inline-end"),
      v.literal("block-start"),
      v.literal("block-end"),
    ),
  ),
  inputGroupButtonSize: v.optional(
    v.union(v.literal("xs"), v.literal("icon-xs"), v.literal("sm"), v.literal("icon-sm")),
  ),
  otpPattern: v.optional(
    v.union(v.literal("default"), v.literal("digits"), v.literal("digits_and_chars")),
  ),
  slotIndex: v.optional(v.number()),
  itemSize: v.optional(
    v.union(v.literal("default"), v.literal("sm"), v.literal("xs")),
  ),
  attachmentState: v.optional(
    v.union(
      v.literal("idle"),
      v.literal("uploading"),
      v.literal("processing"),
      v.literal("error"),
      v.literal("done"),
    ),
  ),
  attachmentSize: v.optional(
    v.union(v.literal("default"), v.literal("sm"), v.literal("xs")),
  ),
  calendarMode: v.optional(
    v.union(v.literal("single"), v.literal("range"), v.literal("multiple")),
  ),
  captionLayout: v.optional(
    v.union(
      v.literal("label"),
      v.literal("dropdown"),
      v.literal("dropdown-months"),
      v.literal("dropdown-years"),
    ),
  ),
  showWeekNumber: v.optional(v.boolean()),
  showOutsideDays: v.optional(v.boolean()),
  buttonVariant: v.optional(
    v.union(
      v.literal("ghost"),
      v.literal("outline"),
      v.literal("default"),
      v.literal("secondary"),
    ),
  ),
  datePickerVariant: v.optional(
    v.union(v.literal("button"), v.literal("input")),
  ),
  dateFormat: v.optional(
    v.union(
      v.literal("PPP"),
      v.literal("PP"),
      v.literal("P"),
      v.literal("yyyy-MM-dd"),
    ),
  ),
  inset: v.optional(v.boolean()),
  shortcut: v.optional(v.string()),
  required: v.optional(v.boolean()),
  shortcuts: v.optional(v.boolean()),
  withHandle: v.optional(v.boolean()),
  defaultSize: v.optional(v.float64()),
  minSize: v.optional(v.float64()),
  maxSize: v.optional(v.float64()),
  sheetSide: v.optional(
    v.union(v.literal("top"), v.literal("right"), v.literal("bottom"), v.literal("left")),
  ),
  showCloseButton: v.optional(v.boolean()),
  tableCaption: v.optional(v.string()),
  tableFooterLabel: v.optional(v.string()),
  tableFooterValue: v.optional(v.string()),
  tablePreviewRows: v.optional(v.float64()),
  selectedModel: v.optional(v.string()),
  reasoningEffort: v.optional(
    v.union(v.literal("low"), v.literal("medium"), v.literal("high")),
  ),

  sidebarTitle: v.optional(v.string()),
  sidebarSubtitle: v.optional(v.string()),
  sidebarNavMode: v.optional(v.union(v.literal("static"), v.literal("dynamic"))),
  sidebarNavBinding: v.optional(v.string()),
  sidebarNavStoreId: v.optional(v.string()),
  sidebarNavStoreName: v.optional(v.string()),
  sidebarStaticItems: v.optional(v.array(sidebarStaticItemValidator)),
  sidebarGroups: v.optional(v.array(sidebarGroupConfigValidator)),
  sidebarCollapsible: v.optional(
    v.union(v.literal("offcanvas"), v.literal("icon"), v.literal("none")),
  ),
  sidebarVariant: v.optional(
    v.union(v.literal("sidebar"), v.literal("floating"), v.literal("inset")),
  ),
  sidebarSide: v.optional(v.union(v.literal("left"), v.literal("right"))),
  sidebarShowTrigger: v.optional(v.boolean()),
  sidebarShowRail: v.optional(v.boolean()),
  sidebarShowSearch: v.optional(v.boolean()),
  sidebarShowBrandHeader: v.optional(v.boolean()),
  sidebarGroupLabel: v.optional(v.string()),
  sidebarGroupCollapsible: v.optional(v.boolean()),
  sidebarItemLink: v.optional(v.string()),
  sidebarItemIcon: v.optional(v.string()),
  sidebarItemBadge: v.optional(v.string()),
  sidebarItemActive: v.optional(v.boolean()),

  topbarTitle: v.optional(v.string()),
  topbarNavMode: v.optional(v.union(v.literal("static"), v.literal("dynamic"))),
  topbarNavBinding: v.optional(v.string()),
  topbarNavStoreId: v.optional(v.string()),
  topbarNavStoreName: v.optional(v.string()),
  topbarStaticItems: v.optional(v.array(sidebarStaticItemValidator)),
  topbarSticky: v.optional(v.boolean()),
  showAuthButtons: v.optional(v.boolean()),
  signInText: v.optional(v.string()),
  signInLink: v.optional(v.string()),
  registerText: v.optional(v.string()),
  registerLink: v.optional(v.string()),

  chatTitle: v.optional(v.string()),
  chatPlaceholder: v.optional(v.string()),
  chatAutoScroll: v.optional(v.boolean()),
  chatShowScrollButton: v.optional(v.boolean()),
  reasoningStreaming: v.optional(v.boolean()),
  reasoningDuration: v.optional(v.string()),
  reasoningDefaultOpen: v.optional(v.boolean()),
  traceStatus: v.optional(
    v.union(v.literal("running"), v.literal("done"), v.literal("error")),
  ),
  chatEmptyTitle: v.optional(v.string()),
  chatEmptyDescription: v.optional(v.string()),
  chatShowAvatars: v.optional(v.boolean()),
  chatAlignment: v.optional(
    v.union(
      v.literal("center"),
      v.literal("left"),
      v.literal("right"),
      v.literal("full"),
      v.literal("floating-right"),
      v.literal("floating-left"),
    ),
  ),
  chatMaxWidth: v.optional(
    v.union(
      v.literal("sm"),
      v.literal("md"),
      v.literal("lg"),
      v.literal("xl"),
      v.literal("2xl"),
      v.literal("3xl"),
      v.literal("4xl"),
      v.literal("full"),
    ),
  ),
  chatHeight: v.optional(
    v.union(v.literal("sm"), v.literal("md"), v.literal("lg"), v.literal("xl"), v.literal("full")),
  ),
  chatMessagesBinding: v.optional(v.string()),
  chatMessagesStoreId: v.optional(v.string()),
  chatMessagesStoreName: v.optional(v.string()),
  chatInputBinding: v.optional(v.string()),
  chatInputStoreId: v.optional(v.string()),
  chatInputStoreName: v.optional(v.string()),
  chatOnSendActionId: v.optional(v.string()),
  chatOnSendActionName: v.optional(v.string()),
  chatOnFetchActionId: v.optional(v.string()),
  chatOnFetchActionName: v.optional(v.string()),
  chatStreamConnectionId: v.optional(v.string()),
  chatStreamProtocol: v.optional(v.union(v.literal("SSE"), v.literal("WEBSOCKET"))),
  chatStreamEventName: v.optional(v.string()),

  customProps: v.optional(v.record(v.string(), v.string())),
  extraProps: v.optional(
    v.record(
      v.string(),
      v.object({
        mode: v.union(v.literal("inline"), v.literal("store_var"), v.literal("expression")),
        value: v.string(),
        storeId: v.optional(v.string()),
        storeName: v.optional(v.string()),
        inverted: v.optional(v.boolean()),
        valueType: v.optional(
          v.union(
            v.literal("string"),
            v.literal("boolean"),
            v.literal("number"),
            v.literal("json"),
          ),
        ),
      }),
    ),
  ),
});

export const themeModeTokensValidator = v.object({
  background: v.optional(v.string()),
  foreground: v.optional(v.string()),
  card: v.optional(v.string()),
  cardForeground: v.optional(v.string()),
  popover: v.optional(v.string()),
  popoverForeground: v.optional(v.string()),
  primary: v.optional(v.string()),
  primaryForeground: v.optional(v.string()),
  secondary: v.optional(v.string()),
  secondaryForeground: v.optional(v.string()),
  muted: v.optional(v.string()),
  mutedForeground: v.optional(v.string()),
  accent: v.optional(v.string()),
  accentForeground: v.optional(v.string()),
  destructive: v.optional(v.string()),
  destructiveForeground: v.optional(v.string()),
  border: v.optional(v.string()),
  input: v.optional(v.string()),
  ring: v.optional(v.string()),
  sidebar: v.optional(v.string()),
  sidebarForeground: v.optional(v.string()),
  sidebarPrimary: v.optional(v.string()),
  sidebarPrimaryForeground: v.optional(v.string()),
  sidebarAccent: v.optional(v.string()),
  sidebarAccentForeground: v.optional(v.string()),
  sidebarBorder: v.optional(v.string()),
  sidebarRing: v.optional(v.string()),
});

export const themeDesignTokensValidator = v.object({
  presetId: v.optional(v.string()),
  primaryColor: v.optional(v.string()),
  primaryForeground: v.optional(v.string()),
  backgroundColor: v.optional(v.string()),
  cardColor: v.optional(v.string()),
  borderColor: v.optional(v.string()),
  radiusRem: v.optional(v.number()),
  fontSans: v.optional(v.string()),
  fontMono: v.optional(v.string()),
  darkModeDefault: v.optional(v.boolean()),
  light: v.optional(themeModeTokensValidator),
  dark: v.optional(themeModeTokensValidator),
});

export const customStudioComponentPropValidator = v.object({
  name: v.string(),
  type: v.union(v.literal("string"), v.literal("number"), v.literal("boolean"), v.literal("action")),
  defaultValue: v.optional(v.string()),
});

export const customStudioComponentValidator = v.object({
  id: v.string(),
  name: v.string(),
  description: v.optional(v.string()),
  mode: v.union(v.literal("prefab"), v.literal("code")),
  defaultGrid: v.object({
    colSpan: v.number(),
    rowSpan: v.number(),
  }),
  minCols: v.optional(v.number()),
  minRows: v.optional(v.number()),
  elements: v.optional(v.array(componentElementBindingValidator)),
  style: v.optional(designStyleConfigValidator),
  tsxCode: v.optional(v.string()),
  cssCode: v.optional(v.string()),
  propsSchema: v.optional(v.array(customStudioComponentPropValidator)),
  createdAt: v.optional(v.number()),
  updatedAt: v.optional(v.number()),
});

export const studioInteractionKindValidator = v.union(
  v.literal("flow"),
  v.literal("overlay"),
  v.literal("expandable"),
  v.literal("conditional"),
);

export const studioStackTierValidator = v.union(
  v.literal("flow"),
  v.literal("sticky"),
  v.literal("overlay"),
  v.literal("elevated"),
  v.literal("toast"),
);

export const studioHtmlTagValidator = v.union(
  v.literal("div"),
  v.literal("section"),
  v.literal("header"),
  v.literal("main"),
  v.literal("aside"),
  v.literal("footer"),
  v.literal("nav"),
);

export const studioNodeInputFields = {
  pageNodeId: v.string(),
  nodeId: v.string(),
  parentId: v.optional(v.string()),
  slotKey: v.optional(v.string()),
  order: v.number(),
  childrenIds: v.optional(v.array(v.string())),

  nodeType: v.union(
    v.literal("frame"),
    v.literal("component"),
    v.literal("children-slot"),
  ),
  componentType: v.optional(v.string()),
  name: v.string(),
  label: v.optional(v.string()),
  variant: v.optional(v.string()),
  placeholder: v.optional(v.string()),
  description: v.optional(v.string()),
  locked: v.optional(v.boolean()),
  hidden: v.optional(v.boolean()),
  linkTo: v.optional(v.string()),
  repeat: v.optional(studioRepeatConfigValidator),
  layout: studioBoxLayoutValidator,
  frameLayout: v.optional(studioFrameLayoutValidator),
  responsive: v.optional(studioResponsiveOverridesValidator),
  style: v.optional(designStyleConfigValidator),
  motionPreset: v.optional(motionPresetValidator),
  visibilityRule: v.optional(visibilityRuleValidator),
  stackTier: v.optional(studioStackTierValidator),
  zOrder: v.optional(v.number()),
  dataset: v.optional(v.record(v.string(), v.string())),

  // Frame-specific
  renderMode: v.optional(v.union(v.literal("server"), v.literal("client"))),
  htmlTag: v.optional(studioHtmlTagValidator),
  sectionId: v.optional(v.string()),

  // Children-slot-specific
  suspenseFallback: v.optional(v.string()),
  animateRouteTransitions: v.optional(v.boolean()),

  // Component-specific
  valueStateName: v.optional(v.string()),
  valueStateId: v.optional(v.string()),
  valueSourceType: v.optional(v.union(v.literal("store"), v.literal("local"))),
  valueStoreName: v.optional(v.string()),
  disabledStateName: v.optional(v.string()),
  disabledStoreName: v.optional(v.string()),
  loadingStateName: v.optional(v.string()),
  loadingStoreName: v.optional(v.string()),
  triggerEvent: v.optional(v.string()),
  actionId: v.optional(v.string()),
  actionName: v.optional(v.string()),
  propMappings: v.optional(componentPropMappingsValidator),
  bindings: v.optional(v.record(v.string(), studioBindingSourceValidator)),
  collectionConfig: v.optional(studioCollectionConfigValidator),
  eventBindings: v.optional(v.record(v.string(), studioEventBindingValidator)),
  interactionKind: v.optional(studioInteractionKindValidator),
  overlayConfig: v.optional(overlayComponentConfigValidator),
  expandableConfig: v.optional(expandableComponentConfigValidator),
  customComponentId: v.optional(v.string()),
  href: v.optional(v.string()),
  src: v.optional(v.string()),
  alt: v.optional(v.string()),
};

export const studioNodeInputValidator = v.object(studioNodeInputFields);
