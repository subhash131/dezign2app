import type {
  StaticPropNormalizer,
  StudioBindingModeOption,
  StudioEventTargetOption,
  StudioTableCellKindOption,
} from "@workspace/types";

export const NONE_VALUE = "__none__" as const;

export const STUDIO_PRIMARY_TRIGGER_EVENTS: ReadonlySet<string> = new Set([
  "click",
  "submit",
  "change",
]);

export const STUDIO_DOM_EVENT_TO_REACT_PROP: Record<string, string> = {
  click: "onClick",
  dblclick: "onDoubleClick",
  keydown: "onKeyDown",
  keyup: "onKeyUp",
  focus: "onFocus",
  blur: "onBlur",
  mouseenter: "onMouseEnter",
  mouseleave: "onMouseLeave",
  contextmenu: "onContextMenu",
  change: "onChange",
  submit: "onSubmit",
};

export const STUDIO_EXTRA_DOM_EVENTS: readonly {
  event: string;
  label: string;
  reactProp: string;
}[] = [
  { event: "click", label: "On Click", reactProp: "onClick" },
  { event: "dblclick", label: "On Double Click", reactProp: "onDoubleClick" },
  { event: "keydown", label: "On Key Down", reactProp: "onKeyDown" },
  { event: "keyup", label: "On Key Up", reactProp: "onKeyUp" },
  { event: "focus", label: "On Focus", reactProp: "onFocus" },
  { event: "blur", label: "On Blur", reactProp: "onBlur" },
  { event: "mouseenter", label: "On Mouse Enter", reactProp: "onMouseEnter" },
  { event: "mouseleave", label: "On Mouse Leave", reactProp: "onMouseLeave" },
  { event: "contextmenu", label: "On Context Menu", reactProp: "onContextMenu" },
  { event: "submit", label: "On Submit / Enter", reactProp: "onSubmit" },
  { event: "change", label: "On Change", reactProp: "onChange" },
];

export const STUDIO_BINDING_MODES: readonly StudioBindingModeOption[] = [
  { id: "static", label: "Val" },
  { id: "state", label: "State" },
  { id: "loopItem", label: "Loop" },
  { id: "route", label: "Route" },
  { id: "expression", label: "Expr" },
];

export const STUDIO_EVENT_TARGET_OPTIONS: readonly StudioEventTargetOption[] = [
  { id: "action", label: "Action" },
  { id: "setter", label: "Set" },
  { id: "navigate", label: "Nav" },
  { id: "overlay", label: "Modal" },
];

export const STUDIO_TABLE_CELL_KIND_OPTIONS: readonly StudioTableCellKindOption[] = [
  { value: "text", label: "Text Cell" },
  { value: "badge", label: "Badge Pill" },
  { value: "avatar", label: "Avatar" },
  { value: "link", label: "Link" },
];

const pickEnum = <T extends string>(
  allowed: readonly T[],
  fallback: T,
): StaticPropNormalizer => (raw) => {
  const str = String(raw ?? fallback);
  return (allowed as readonly string[]).includes(str) ? str : fallback;
};

const toStringVal: StaticPropNormalizer = (raw) => String(raw ?? "");
const toBooleanVal: StaticPropNormalizer = (raw) => Boolean(raw);
const toFiniteInt = (fallback: number): StaticPropNormalizer => (raw) => {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
};

export const STATIC_PROP_MAPPING_NORMALIZERS: Record<
  string,
  StaticPropNormalizer
> = {
  inputType: toStringVal,
  buttonSize: toStringVal,
  cardSize: toStringVal,
  hasLabel: toBooleanVal,
  defaultValue: (raw) => (typeof raw === "number" ? raw : String(raw ?? "")),
  orientation: pickEnum(["horizontal", "vertical"] as const, "horizontal"),
  switchSize: pickEnum(["sm", "default"] as const, "default"),
  selectSize: pickEnum(["sm", "default"] as const, "default"),
  invalid: toBooleanVal,
  defaultChecked: toBooleanVal,
  selectionMode: pickEnum(["single", "multiple"] as const, "single"),
  collapsible: toBooleanVal,
  alignItemWithTrigger: toBooleanVal,
  multiple: toBooleanVal,
  autoHighlight: toBooleanVal,
  showClear: toBooleanVal,
  addonAlign: pickEnum(
    ["inline-start", "inline-end", "block-start", "block-end"] as const,
    "inline-start",
  ),
  inputGroupButtonSize: pickEnum(["xs", "icon-xs", "sm", "icon-sm"] as const, "xs"),
  icon: toStringVal,
  iconPosition: pickEnum(["left", "right"] as const, "left"),
  maxLength: toFiniteInt(6),
  otpPattern: pickEnum(["default", "digits", "digits_and_chars"] as const, "default"),
  slotIndex: toFiniteInt(0),
  itemSize: pickEnum(["default", "sm", "xs"] as const, "default"),
  attachmentState: pickEnum(
    ["idle", "uploading", "processing", "error", "done"] as const,
    "done",
  ),
  attachmentSize: pickEnum(["default", "sm", "xs"] as const, "default"),
  calendarMode: pickEnum(["single", "range", "multiple"] as const, "single"),
  captionLayout: pickEnum(
    ["label", "dropdown", "dropdown-months", "dropdown-years"] as const,
    "label",
  ),
  showWeekNumber: toBooleanVal,
  showOutsideDays: toBooleanVal,
  buttonVariant: pickEnum(["ghost", "outline", "default", "secondary"] as const, "ghost"),
  inset: toBooleanVal,
  shortcut: toStringVal,
  required: toBooleanVal,
  shortcuts: toBooleanVal,
  tableCaption: toStringVal,
  tableFooterLabel: toStringVal,
  tableFooterValue: toStringVal,
  selectedModel: (raw) => String(raw ?? "gpt-5"),
  reasoningEffort: pickEnum(["low", "medium", "high"] as const, "medium"),
  chatTitle: toStringVal,
  chatEmptyTitle: toStringVal,
  chatEmptyDescription: toStringVal,
  chatShowAvatars: toBooleanVal,
  chatAutoScroll: toBooleanVal,
  chatShowScrollButton: toBooleanVal,
};
