import type { CustomTypeItem } from "../types/custom-types";
import type { ComponentBindingType } from "../types/simulation";
import type {
  StudioBindingSource,
  StudioComponentNode,
  StudioFrameNode,
  StudioNode,
  StudioRepeatConfig,
} from "../types/studio";

export type PrimitiveBindingPropKind =
  | "text"
  | "number"
  | "boolean"
  | "asset"
  | "route"
  | "array"
  | "enum";

export type PrimitiveBindingCategory = "content" | "input" | "guard";

export interface PrimitivePropDescriptor {
  key: string;
  label: string;
  kind: PrimitiveBindingPropKind;
  category: PrimitiveBindingCategory;
  placeholder?: string;
  defaultValue?: string | number | boolean;
  enumOptions?: Array<{ value: string; label: string }>;
  /** Whether this binding drives a controlled two-way input value */
  twoWay?: boolean;
  /** Corresponding setter target hint if two-way */
  valueFormat?: "string" | "number" | "boolean" | "string[]";
  description?: string;
}

export interface PrimitiveEventDescriptor {
  event:
    | "click"
    | "change"
    | "submit"
    | "select"
    | "rowClick"
    | "openChange"
    | "dblclick"
    | "keydown"
    | "keyup"
    | "focus"
    | "blur"
    | "mouseenter"
    | "mouseleave"
    | "contextmenu"
    | (string & {});
  label: string;
}

export interface PrimitiveSlotDescriptor {
  key: string;
  label: string;
  description?: string;
}

export interface PrimitiveBindingSchema {
  componentType: ComponentBindingType;
  props: PrimitivePropDescriptor[];
  events: PrimitiveEventDescriptor[];
  slots?: PrimitiveSlotDescriptor[];
  supportsOptions?: boolean;
  supportsTableColumns?: boolean;
  supportsExpandableItems?: boolean;
}

const COMMON_GUARD_PROPS: PrimitivePropDescriptor[] = [
  {
    key: "disabled",
    label: "Disabled",
    kind: "boolean",
    category: "guard",
    defaultValue: false,
  },
];

const INPUT_GUARD_PROPS: PrimitivePropDescriptor[] = [
  ...COMMON_GUARD_PROPS,
  {
    key: "readOnly",
    label: "Read Only",
    kind: "boolean",
    category: "guard",
    defaultValue: false,
  },
];

export const PRIMITIVE_BINDING_SCHEMAS: Record<string, PrimitiveBindingSchema> = {
  text: {
    componentType: "text",
    props: [
      { key: "text", label: "Text Content", kind: "text", category: "content", placeholder: "Heading or paragraph..." },
    ],
    events: [{ event: "click", label: "On Click" }],
  },
  link: {
    componentType: "link",
    props: [
      { key: "label", label: "Link Text", kind: "text", category: "content", placeholder: "Go to page" },
      { key: "href", label: "Destination Href", kind: "route", category: "content", placeholder: "/dashboard" },
    ],
    events: [{ event: "click", label: "On Click" }],
  },
  image: {
    componentType: "image",
    props: [
      { key: "src", label: "Image Source URL", kind: "asset", category: "content", placeholder: "/hero.png" },
      { key: "alt", label: "Alt Text", kind: "text", category: "content", placeholder: "Descriptive alt text" },
    ],
    events: [{ event: "click", label: "On Click" }],
  },
  button: {
    componentType: "button",
    props: [
      { key: "label", label: "Button Label", kind: "text", category: "content", placeholder: "Submit" },
      { key: "icon", label: "Icon Name", kind: "text", category: "content", placeholder: "Sparkles" },
      {
        key: "iconPosition",
        label: "Icon Position",
        kind: "enum",
        category: "content",
        defaultValue: "left",
        enumOptions: [
          { value: "left", label: "Left" },
          { value: "right", label: "Right" },
        ],
      },
      {
        key: "buttonSize",
        label: "Size",
        kind: "enum",
        category: "content",
        defaultValue: "default",
        enumOptions: [
          { value: "default", label: "Default" },
          { value: "sm", label: "SM" },
          { value: "lg", label: "LG" },
          { value: "icon", label: "Icon" },
        ],
      },
      { key: "loading", label: "Loading", kind: "boolean", category: "guard", defaultValue: false },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "click", label: "On Click" }],
  },
  "button-group": {
    componentType: "button-group",
    props: [
      {
        key: "orientation",
        label: "Orientation",
        kind: "enum",
        category: "content",
        defaultValue: "horizontal",
        enumOptions: [
          { value: "horizontal", label: "Horizontal" },
          { value: "vertical", label: "Vertical" },
        ],
      },
    ],
    events: [{ event: "select", label: "On Option Click" }],
    supportsOptions: true,
  },
  input: {
    componentType: "input",
    props: [
      { key: "placeholder", label: "Placeholder", kind: "text", category: "content", placeholder: "you@example.com" },
      {
        key: "inputType",
        label: "Input Type",
        kind: "enum",
        category: "content",
        defaultValue: "text",
        enumOptions: [
          { value: "text", label: "Text" },
          { value: "email", label: "Email" },
          { value: "password", label: "Password" },
          { value: "number", label: "Number" },
          { value: "search", label: "Search" },
          { value: "url", label: "URL" },
          { value: "tel", label: "Phone" },
          { value: "date", label: "Date" },
        ],
      },
      { key: "value", label: "Input Value", kind: "text", category: "input", twoWay: true, valueFormat: "string" },
      ...INPUT_GUARD_PROPS,
    ],
    events: [
      { event: "change", label: "On Change" },
      { event: "submit", label: "On Enter / Submit" },
    ],
  },
  "input-group": {
    componentType: "input-group",
    props: [
      ...COMMON_GUARD_PROPS,
    ],
    events: [],
    slots: [{ key: "content", label: "Group Parts" }],
  },
  "input-group-input": {
    componentType: "input-group-input",
    props: [
      { key: "placeholder", label: "Placeholder", kind: "text", category: "content", placeholder: "Search..." },
      { key: "value", label: "Input Value", kind: "text", category: "input", twoWay: true, valueFormat: "string" },
      { key: "invalid", label: "Invalid (aria-invalid)", kind: "boolean", category: "content", defaultValue: false },
      ...INPUT_GUARD_PROPS,
    ],
    events: [{ event: "change", label: "On Change" }],
  },
  "input-group-textarea": {
    componentType: "input-group-textarea",
    props: [
      { key: "placeholder", label: "Placeholder", kind: "text", category: "content", placeholder: "Enter message..." },
      { key: "value", label: "Textarea Value", kind: "text", category: "input", twoWay: true, valueFormat: "string" },
      { key: "invalid", label: "Invalid (aria-invalid)", kind: "boolean", category: "content", defaultValue: false },
      ...INPUT_GUARD_PROPS,
    ],
    events: [{ event: "change", label: "On Change" }],
  },
  "input-group-addon": {
    componentType: "input-group-addon",
    props: [
      {
        key: "addonAlign",
        label: "Align",
        kind: "enum",
        category: "content",
        defaultValue: "inline-start",
        enumOptions: [
          { value: "inline-start", label: "Inline Start" },
          { value: "inline-end", label: "Inline End" },
          { value: "block-start", label: "Block Start" },
          { value: "block-end", label: "Block End" },
        ],
      },
    ],
    events: [],
    slots: [{ key: "content", label: "Addon Content" }],
  },
  "input-group-button": {
    componentType: "input-group-button",
    props: [
      { key: "label", label: "Button Label", kind: "text", category: "content", placeholder: "Search" },
      { key: "icon", label: "Icon Name", kind: "text", category: "content", placeholder: "Copy" },
      {
        key: "inputGroupButtonSize",
        label: "Size",
        kind: "enum",
        category: "content",
        defaultValue: "xs",
        enumOptions: [
          { value: "xs", label: "XS" },
          { value: "sm", label: "SM" },
          { value: "icon-xs", label: "Icon XS" },
          { value: "icon-sm", label: "Icon SM" },
        ],
      },
      {
        key: "variant",
        label: "Variant",
        kind: "enum",
        category: "content",
        defaultValue: "ghost",
        enumOptions: [
          { value: "ghost", label: "Ghost" },
          { value: "default", label: "Default" },
          { value: "outline", label: "Outline" },
          { value: "secondary", label: "Secondary" },
          { value: "destructive", label: "Destructive" },
          { value: "link", label: "Link" },
        ],
      },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "click", label: "On Click" }],
  },
  "input-group-text": {
    componentType: "input-group-text",
    props: [
      { key: "label", label: "Text", kind: "text", category: "content", placeholder: "https://" },
      { key: "icon", label: "Icon Name", kind: "text", category: "content", placeholder: "Search" },
    ],
    events: [],
  },
  "input-otp": {
    componentType: "input-otp",
    props: [
      { key: "maxLength", label: "Code Length", kind: "number", category: "content", defaultValue: 6 },
      {
        key: "otpPattern",
        label: "Pattern",
        kind: "enum",
        category: "content",
        defaultValue: "default",
        enumOptions: [
          { value: "default", label: "Default" },
          { value: "digits", label: "Digits Only" },
          { value: "digits_and_chars", label: "Alphanumeric" },
        ],
      },
      { key: "value", label: "OTP Value", kind: "text", category: "input", twoWay: true, valueFormat: "string" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [
      { event: "change", label: "On Change" },
      { event: "submit", label: "On Complete" },
    ],
    slots: [{ key: "content", label: "OTP Groups" }],
  },
  "input-otp-group": {
    componentType: "input-otp-group",
    props: [],
    events: [],
    slots: [{ key: "content", label: "OTP Slots" }],
  },
  "input-otp-slot": {
    componentType: "input-otp-slot",
    props: [
      { key: "slotIndex", label: "Slot Index", kind: "number", category: "content", defaultValue: 0 },
      { key: "invalid", label: "Invalid (aria-invalid)", kind: "boolean", category: "content", defaultValue: false },
    ],
    events: [],
  },
  "input-otp-separator": {
    componentType: "input-otp-separator",
    props: [],
    events: [],
  },
  textarea: {
    componentType: "textarea",
    props: [
      { key: "placeholder", label: "Placeholder", kind: "text", category: "content", placeholder: "Write something..." },
      { key: "value", label: "Text Value", kind: "text", category: "input", twoWay: true, valueFormat: "string" },
      ...INPUT_GUARD_PROPS,
    ],
    events: [{ event: "change", label: "On Change" }],
  },
  checkbox: {
    componentType: "checkbox",
    props: [
      { key: "checked", label: "Checked State", kind: "boolean", category: "input", twoWay: true, valueFormat: "boolean" },
      { key: "defaultChecked", label: "Default Checked", kind: "boolean", category: "content", defaultValue: false },
      { key: "invalid", label: "Invalid (aria-invalid)", kind: "boolean", category: "content", defaultValue: false },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "change", label: "On Checked Change" }],
  },
  switch: {
    componentType: "switch",
    props: [
      { key: "checked", label: "Checked State", kind: "boolean", category: "input", twoWay: true, valueFormat: "boolean" },
      { key: "defaultChecked", label: "Default Checked", kind: "boolean", category: "content", defaultValue: false },
      {
        key: "switchSize",
        label: "Size",
        kind: "enum",
        category: "content",
        defaultValue: "default",
        enumOptions: [
          { value: "default", label: "Default" },
          { value: "sm", label: "Small" },
        ],
      },
      { key: "invalid", label: "Invalid (aria-invalid)", kind: "boolean", category: "content", defaultValue: false },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "change", label: "On Checked Change" }],
  },
  "radio-group": {
    componentType: "radio-group",
    props: [
      { key: "value", label: "Selected Value", kind: "text", category: "input", twoWay: true, valueFormat: "string" },
      { key: "defaultValue", label: "Default Value", kind: "text", category: "content", placeholder: "option-one" },
      {
        key: "orientation",
        label: "Orientation",
        kind: "enum",
        category: "content",
        defaultValue: "vertical",
        enumOptions: [
          { value: "vertical", label: "Vertical" },
          { value: "horizontal", label: "Horizontal" },
        ],
      },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "change", label: "On Value Change" }],
    slots: [{ key: "content", label: "Radio Items" }],
    supportsOptions: true,
  },
  "radio-group-item": {
    componentType: "radio-group-item",
    props: [
      { key: "label", label: "Item Label", kind: "text", category: "content", placeholder: "Option One" },
      { key: "value", label: "Item Value", kind: "text", category: "content", placeholder: "option-one" },
      { key: "invalid", label: "Invalid (aria-invalid)", kind: "boolean", category: "content", defaultValue: false },
      { key: "disabled", label: "Disabled", kind: "boolean", category: "content", defaultValue: false },
    ],
    events: [],
  },
  select: {
    componentType: "select",
    props: [
      { key: "label", label: "Field Label", kind: "text", category: "content", placeholder: "Role" },
      { key: "placeholder", label: "Placeholder", kind: "text", category: "content", placeholder: "Select an option" },
      { key: "value", label: "Selected Value", kind: "text", category: "input", twoWay: true, valueFormat: "string" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "change", label: "On Value Change" }],
    slots: [
      { key: "trigger", label: "Select Trigger" },
      { key: "content", label: "Select Content" },
    ],
    supportsOptions: true,
  },
  "select-trigger": {
    componentType: "select-trigger",
    props: [
      {
        key: "selectSize",
        label: "Size",
        kind: "enum",
        category: "content",
        defaultValue: "default",
        enumOptions: [
          { value: "default", label: "Default" },
          { value: "sm", label: "Small" },
        ],
      },
      { key: "invalid", label: "Invalid (aria-invalid)", kind: "boolean", category: "content", defaultValue: false },
      { key: "disabled", label: "Disabled", kind: "boolean", category: "content", defaultValue: false },
    ],
    events: [],
    slots: [{ key: "content", label: "Trigger Content" }],
  },
  "select-value": {
    componentType: "select-value",
    props: [
      { key: "placeholder", label: "Placeholder", kind: "text", category: "content", placeholder: "Select an option" },
    ],
    events: [],
  },
  "select-content": {
    componentType: "select-content",
    props: [
      { key: "alignItemWithTrigger", label: "Align With Trigger", kind: "boolean", category: "content", defaultValue: true },
    ],
    events: [],
    slots: [{ key: "content", label: "Dropdown Items" }],
  },
  "select-group": {
    componentType: "select-group",
    props: [],
    events: [],
    slots: [{ key: "content", label: "Group Items" }],
  },
  "select-label": {
    componentType: "select-label",
    props: [
      { key: "label", label: "Group Label", kind: "text", category: "content", placeholder: "Options" },
    ],
    events: [],
  },
  "select-item": {
    componentType: "select-item",
    props: [
      { key: "label", label: "Item Label", kind: "text", category: "content", placeholder: "Option 1" },
      { key: "value", label: "Item Value", kind: "text", category: "content", placeholder: "option-1" },
      { key: "disabled", label: "Disabled", kind: "boolean", category: "content", defaultValue: false },
    ],
    events: [],
  },
  "select-separator": {
    componentType: "select-separator",
    props: [],
    events: [],
  },
  combobox: {
    componentType: "combobox",
    props: [
      { key: "value", label: "Selected Value", kind: "text", category: "input", twoWay: true, valueFormat: "string" },
      { key: "multiple", label: "Multiple", kind: "boolean", category: "content", defaultValue: false },
      { key: "autoHighlight", label: "Auto Highlight", kind: "boolean", category: "content", defaultValue: false },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "change", label: "On Value Change" }],
    slots: [
      { key: "input", label: "Combobox Input" },
      { key: "content", label: "Combobox Content" },
    ],
    supportsOptions: true,
  },
  "combobox-input": {
    componentType: "combobox-input",
    props: [
      { key: "placeholder", label: "Placeholder", kind: "text", category: "content", placeholder: "Select a framework" },
      { key: "showClear", label: "Show Clear Button", kind: "boolean", category: "content", defaultValue: false },
      { key: "invalid", label: "Invalid (aria-invalid)", kind: "boolean", category: "content", defaultValue: false },
      { key: "disabled", label: "Disabled", kind: "boolean", category: "content", defaultValue: false },
    ],
    events: [],
  },
  "combobox-content": {
    componentType: "combobox-content",
    props: [],
    events: [],
    slots: [{ key: "content", label: "Popup Content" }],
  },
  "combobox-empty": {
    componentType: "combobox-empty",
    props: [
      { key: "label", label: "Empty Message", kind: "text", category: "content", placeholder: "No items found." },
    ],
    events: [],
  },
  "combobox-list": {
    componentType: "combobox-list",
    props: [],
    events: [],
    slots: [{ key: "content", label: "List Items" }],
  },
  "combobox-group": {
    componentType: "combobox-group",
    props: [],
    events: [],
    slots: [{ key: "content", label: "Group Items" }],
  },
  "combobox-label": {
    componentType: "combobox-label",
    props: [
      { key: "label", label: "Group Label", kind: "text", category: "content", placeholder: "Frameworks" },
    ],
    events: [],
  },
  "combobox-item": {
    componentType: "combobox-item",
    props: [
      { key: "label", label: "Item Label", kind: "text", category: "content", placeholder: "Next.js" },
      { key: "value", label: "Item Value", kind: "text", category: "content", placeholder: "next" },
      { key: "disabled", label: "Disabled", kind: "boolean", category: "content", defaultValue: false },
    ],
    events: [],
  },
  "combobox-separator": {
    componentType: "combobox-separator",
    props: [],
    events: [],
  },
  slider: {
    componentType: "slider",
    props: [
      { key: "value", label: "Numeric Value", kind: "number", category: "input", twoWay: true, valueFormat: "number", defaultValue: 50 },
      { key: "defaultValue", label: "Default Values (comma-separated)", kind: "text", category: "content", placeholder: "33 or 25, 75" },
      { key: "min", label: "Min", kind: "number", category: "content", defaultValue: 0 },
      { key: "max", label: "Max", kind: "number", category: "content", defaultValue: 100 },
      { key: "step", label: "Step", kind: "number", category: "content", defaultValue: 1 },
      {
        key: "orientation",
        label: "Orientation",
        kind: "enum",
        category: "content",
        defaultValue: "horizontal",
        enumOptions: [
          { value: "horizontal", label: "Horizontal" },
          { value: "vertical", label: "Vertical" },
        ],
      },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "change", label: "On Value Change" }],
  },
  toggle: {
    componentType: "toggle",
    props: [
      { key: "label", label: "Toggle Label", kind: "text", category: "content", placeholder: "Bold" },
      { key: "pressed", label: "Pressed State", kind: "boolean", category: "input", twoWay: true, valueFormat: "boolean" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "change", label: "On Pressed Change" }],
  },
  "toggle-group": {
    componentType: "toggle-group",
    props: [
      {
        key: "selectionMode",
        label: "Selection Mode",
        kind: "enum",
        category: "content",
        defaultValue: "single",
        enumOptions: [
          { value: "single", label: "Single" },
          { value: "multiple", label: "Multiple" },
        ],
      },
      { key: "value", label: "Active Value", kind: "text", category: "input", twoWay: true, valueFormat: "string" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "change", label: "On Value Change" }],
    supportsOptions: true,
  },
  calendar: {
    componentType: "calendar",
    props: [
      { key: "value", label: "Selected Date(s)", kind: "text", category: "input", twoWay: true, valueFormat: "string" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "select", label: "On Date Select" }],
  },
  "date-picker": {
    componentType: "date-picker",
    props: [
      { key: "placeholder", label: "Placeholder", kind: "text", category: "content", placeholder: "Pick a date" },
      { key: "value", label: "Selected Date(s)", kind: "text", category: "input", twoWay: true, valueFormat: "string" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "select", label: "On Date Select" }],
  },
  questionnaire: {
    componentType: "questionnaire",
    props: [
      { key: "shortcuts", label: "Keyboard Shortcuts", kind: "boolean", category: "content", defaultValue: false },
      { key: "value", label: "Answers State", kind: "text", category: "input", twoWay: true, valueFormat: "string" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "submit", label: "On Submit" }],
    slots: [{ key: "content", label: "Questionnaire Parts" }],
  },
  "questionnaire-progress": {
    componentType: "questionnaire-progress",
    props: [],
    events: [],
  },
  "questionnaire-item": {
    componentType: "questionnaire-item",
    props: [
      { key: "value", label: "Field Name", kind: "text", category: "content", placeholder: "direction" },
      { key: "required", label: "Required", kind: "boolean", category: "content", defaultValue: false },
      { key: "multiple", label: "Multiple Selection", kind: "boolean", category: "content", defaultValue: false },
      ...COMMON_GUARD_PROPS,
    ],
    events: [],
    slots: [{ key: "content", label: "Question Parts" }],
  },
  "questionnaire-title": {
    componentType: "questionnaire-title",
    props: [{ key: "label", label: "Prompt Title", kind: "text", category: "content", placeholder: "What should we prototype next?" }],
    events: [],
  },
  "questionnaire-description": {
    componentType: "questionnaire-description",
    props: [{ key: "label", label: "Description", kind: "text", category: "content", placeholder: "Choose a direction or write your own." }],
    events: [],
  },
  "questionnaire-choices": {
    componentType: "questionnaire-choices",
    props: [],
    events: [],
    slots: [{ key: "content", label: "Choices & Input" }],
  },
  "questionnaire-choice": {
    componentType: "questionnaire-choice",
    props: [
      { key: "label", label: "Choice Label", kind: "text", category: "content", placeholder: "Delegation" },
      { key: "description", label: "Choice Description", kind: "text", category: "content", placeholder: "Optional description" },
      { key: "value", label: "Choice Value", kind: "text", category: "content", placeholder: "delegation" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [],
  },
  "questionnaire-input": {
    componentType: "questionnaire-input",
    props: [
      { key: "label", label: "Accessible Label", kind: "text", category: "content", placeholder: "Another answer" },
      { key: "placeholder", label: "Placeholder", kind: "text", category: "content", placeholder: "Type another answer..." },
      ...COMMON_GUARD_PROPS,
    ],
    events: [],
  },
  "questionnaire-error": {
    componentType: "questionnaire-error",
    props: [{ key: "label", label: "Error Message", kind: "text", category: "guard", placeholder: "Please select an option." }],
    events: [],
  },
  "questionnaire-actions": {
    componentType: "questionnaire-actions",
    props: [],
    events: [],
    slots: [{ key: "content", label: "Action Buttons" }],
  },
  "questionnaire-previous": {
    componentType: "questionnaire-previous",
    props: [{ key: "label", label: "Button Label", kind: "text", category: "content", placeholder: "Previous" }],
    events: [],
  },
  "questionnaire-skip": {
    componentType: "questionnaire-skip",
    props: [{ key: "label", label: "Button Label", kind: "text", category: "content", placeholder: "Skip" }],
    events: [],
  },
  "questionnaire-next": {
    componentType: "questionnaire-next",
    props: [{ key: "label", label: "Button Label", kind: "text", category: "content", placeholder: "Next" }],
    events: [],
  },
  "questionnaire-submit": {
    componentType: "questionnaire-submit",
    props: [{ key: "label", label: "Button Label", kind: "text", category: "content", placeholder: "Submit" }],
    events: [],
  },
  field: {
    componentType: "field",
    props: [
      { key: "label", label: "Field Label", kind: "text", category: "content", placeholder: "Field Label" },
      { key: "description", label: "Helper Text", kind: "text", category: "content", placeholder: "We never share your email." },
      { key: "error", label: "Validation Error", kind: "text", category: "guard", placeholder: "Required field" },
      {
        key: "orientation",
        label: "Orientation",
        kind: "enum",
        category: "content",
        defaultValue: "vertical",
        enumOptions: [
          { value: "vertical", label: "Vertical" },
          { value: "horizontal", label: "Horizontal" },
        ],
      },
    ],
    events: [],
    slots: [{ key: "control", label: "Field Control", description: "Input, Select, Switch, or Slider inside this Field" }],
  },
  badge: {
    componentType: "badge",
    props: [
      { key: "label", label: "Badge Text", kind: "text", category: "content", placeholder: "Badge" },
      {
        key: "variant",
        label: "Variant",
        kind: "enum",
        category: "content",
        defaultValue: "default",
        enumOptions: [
          { value: "default", label: "Default" },
          { value: "secondary", label: "Secondary" },
          { value: "destructive", label: "Destructive" },
          { value: "outline", label: "Outline" },
          { value: "ghost", label: "Ghost" },
          { value: "link", label: "Link" },
        ],
      },
      { key: "icon", label: "Icon Name", kind: "text", category: "content", placeholder: "BadgeCheck" },
      {
        key: "iconPosition",
        label: "Icon Position",
        kind: "enum",
        category: "content",
        defaultValue: "left",
        enumOptions: [
          { value: "left", label: "Left (inline-start)" },
          { value: "right", label: "Right (inline-end)" },
        ],
      },
      { key: "loading", label: "Show Spinner", kind: "boolean", category: "content", defaultValue: false },
      { key: "href", label: "Link URL (asChild)", kind: "text", category: "content", placeholder: "https://..." },
    ],
    events: [{ event: "click", label: "On Click" }],
  },
  alert: {
    componentType: "alert",
    props: [
      {
        key: "variant",
        label: "Variant",
        kind: "enum",
        category: "content",
        defaultValue: "default",
        enumOptions: [
          { value: "default", label: "Default" },
          { value: "destructive", label: "Destructive" },
        ],
      },
      { key: "icon", label: "Icon Name", kind: "text", category: "content", placeholder: "Info" },
    ],
    events: [],
    slots: [{ key: "content", label: "Alert Content" }],
  },
  "alert-title": {
    componentType: "alert-title",
    props: [
      { key: "label", label: "Title", kind: "text", category: "content", placeholder: "Heads up!" },
    ],
    events: [],
  },
  "alert-description": {
    componentType: "alert-description",
    props: [
      { key: "label", label: "Description", kind: "text", category: "content", placeholder: "Status notification banner" },
    ],
    events: [],
  },
  "alert-action": {
    componentType: "alert-action",
    props: [],
    events: [],
    slots: [{ key: "content", label: "Action Content" }],
  },
  avatar: {
    componentType: "avatar",
    props: [
      { key: "src", label: "Avatar Image URL", kind: "asset", category: "content", placeholder: "https://..." },
      { key: "fallback", label: "Fallback Initials", kind: "text", category: "content", placeholder: "JD" },
    ],
    events: [{ event: "click", label: "On Click" }],
  },
  progress: {
    componentType: "progress",
    props: [
      { key: "label", label: "Label", kind: "text", category: "content", placeholder: "Completion" },
      { key: "value", label: "Value (0-100)", kind: "number", category: "input", defaultValue: 65 },
      { key: "showPercent", label: "Show Percent", kind: "boolean", category: "content", defaultValue: true },
    ],
    events: [],
  },
  skeleton: {
    componentType: "skeleton",
    props: [
      {
        key: "shape",
        label: "Shape",
        kind: "enum",
        category: "content",
        defaultValue: "rect",
        enumOptions: [
          { value: "rect", label: "Rectangle" },
          { value: "line", label: "Text Line" },
          { value: "circle", label: "Circle Avatar" },
        ],
      },
    ],
    events: [],
  },
  spinner: {
    componentType: "spinner",
    props: [
      { key: "label", label: "Loading Text", kind: "text", category: "content", placeholder: "Loading..." },
    ],
    events: [],
  },
  kbd: {
    componentType: "kbd",
    props: [
      { key: "label", label: "Shortcut Keys", kind: "text", category: "content", placeholder: "⌘ K" },
    ],
    events: [],
  },
  empty: {
    componentType: "empty",
    props: [
      { key: "title", label: "Empty Title", kind: "text", category: "content", placeholder: "No items yet" },
      { key: "description", label: "Empty Description", kind: "text", category: "content", placeholder: "Create your first record to get started." },
      { key: "icon", label: "Icon Name", kind: "text", category: "content", placeholder: "Inbox" },
    ],
    events: [],
    slots: [
      { key: "header", label: "Empty Header" },
      { key: "actions", label: "Empty Actions", description: "Buttons or links inside empty state" },
    ],
  },
  icon: {
    componentType: "icon",
    props: [
      { key: "icon", label: "Icon Name", kind: "text", category: "content", defaultValue: "Sparkles", placeholder: "Sparkles" },
      { key: "iconSize", label: "Size (px)", kind: "number", category: "content", defaultValue: 20 },
      { key: "iconStrokeWidth", label: "Stroke Width", kind: "number", category: "content", defaultValue: 2 },
    ],
    events: [{ event: "click", label: "On Click" }],
  },
  separator: {
    componentType: "separator",
    props: [
      {
        key: "orientation",
        label: "Orientation",
        kind: "enum",
        category: "content",
        defaultValue: "horizontal",
        enumOptions: [
          { value: "horizontal", label: "Horizontal" },
          { value: "vertical", label: "Vertical" },
        ],
      },
      {
        key: "decorative",
        label: "Decorative",
        kind: "boolean",
        category: "content",
        defaultValue: true,
        description: "When true, signifies the separator is purely visual and hidden from screen readers.",
      },
    ],
    events: [],
  },
  "aspect-ratio": {
    componentType: "aspect-ratio",
    props: [
      {
        key: "ratio",
        label: "Aspect Ratio",
        kind: "enum",
        category: "content",
        defaultValue: "16/9",
        enumOptions: [
          { value: "16/9", label: "16:9" },
          { value: "4/3", label: "4:3" },
          { value: "1/1", label: "1:1" },
          { value: "21/9", label: "21:9" },
        ],
      },
    ],
    events: [],
    slots: [{ key: "content", label: "Media Content" }],
  },
  table: {
    componentType: "table",
    props: [
      { key: "rows", label: "Rows Array", kind: "array", category: "input" },
      { key: "emptyText", label: "Empty Row Message", kind: "text", category: "content", placeholder: "No records found" },
      { key: "tableCaption", label: "Table Caption", kind: "text", category: "content", placeholder: "A list of your recent invoices." },
      { key: "tableFooterLabel", label: "Footer Label", kind: "text", category: "content", placeholder: "Total" },
      { key: "tableFooterValue", label: "Footer Value", kind: "text", category: "content", placeholder: "$2,500.00" },
    ],
    events: [{ event: "rowClick", label: "On Row Click" }],
    slots: [{ key: "content", label: "Table Parts" }],
    supportsTableColumns: true,
  },
  "table-header": {
    componentType: "table-header",
    props: [...COMMON_GUARD_PROPS],
    events: [],
    slots: [{ key: "content", label: "Header Rows" }],
  },
  "table-body": {
    componentType: "table-body",
    props: [
      { key: "rows", label: "Rows Array", kind: "array", category: "input" },
      { key: "emptyText", label: "Empty Row Message", kind: "text", category: "content", placeholder: "No records found" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [],
    slots: [{ key: "content", label: "Body Rows" }],
  },
  "table-footer": {
    componentType: "table-footer",
    props: [...COMMON_GUARD_PROPS],
    events: [],
    slots: [{ key: "content", label: "Footer Rows" }],
  },
  "table-row": {
    componentType: "table-row",
    props: [...COMMON_GUARD_PROPS],
    events: [{ event: "click", label: "On Row Click" }],
    slots: [{ key: "content", label: "Cells" }],
  },
  "table-head": {
    componentType: "table-head",
    props: [
      { key: "label", label: "Header Text", kind: "text", category: "content", placeholder: "Column" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [],
    slots: [{ key: "content", label: "Header Content" }],
  },
  "table-cell": {
    componentType: "table-cell",
    props: [
      { key: "label", label: "Cell Text", kind: "text", category: "content", placeholder: "Value" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [],
    slots: [{ key: "content", label: "Cell Content" }],
  },
  "table-caption": {
    componentType: "table-caption",
    props: [
      { key: "label", label: "Caption", kind: "text", category: "content", placeholder: "A list of your recent invoices." },
      ...COMMON_GUARD_PROPS,
    ],
    events: [],
    slots: [{ key: "content", label: "Caption Content" }],
  },
  card: {
    componentType: "card",
    props: [
      { key: "title", label: "Card Title", kind: "text", category: "content", placeholder: "Card Title" },
      { key: "description", label: "Card Description", kind: "text", category: "content", placeholder: "Card Description" },
      {
        key: "cardSize",
        label: "Size",
        kind: "enum",
        category: "content",
        defaultValue: "default",
        enumOptions: [
          { value: "default", label: "Default" },
          { value: "sm", label: "Small (sm)" },
        ],
      },
    ],
    events: [{ event: "click", label: "On Click" }],
    slots: [
      { key: "header", label: "Card Header" },
      { key: "content", label: "Card Content" },
      { key: "footer", label: "Card Footer" },
    ],
  },
  "card-header": {
    componentType: "card-header",
    props: [
      { key: "title", label: "Header Title", kind: "text", category: "content", placeholder: "Card Title" },
      { key: "description", label: "Header Description", kind: "text", category: "content", placeholder: "Card Description" },
    ],
    events: [],
    slots: [{ key: "content", label: "Header Elements" }],
  },
  "card-title": {
    componentType: "card-title",
    props: [
      { key: "text", label: "Title Text", kind: "text", category: "content", placeholder: "Card Title" },
    ],
    events: [],
  },
  "card-description": {
    componentType: "card-description",
    props: [
      { key: "text", label: "Description Text", kind: "text", category: "content", placeholder: "Card Description" },
    ],
    events: [],
  },
  "card-action": {
    componentType: "card-action",
    props: [],
    events: [],
    slots: [{ key: "content", label: "Action Buttons" }],
  },
  "card-content": {
    componentType: "card-content",
    props: [
      { key: "text", label: "Content Text", kind: "text", category: "content", placeholder: "Card Content" },
    ],
    events: [],
    slots: [{ key: "content", label: "Card Body" }],
  },
  "card-footer": {
    componentType: "card-footer",
    props: [
      { key: "text", label: "Footer Text", kind: "text", category: "content", placeholder: "Card Footer" },
    ],
    events: [],
    slots: [{ key: "content", label: "Footer Content" }],
  },
  form: {
    componentType: "form",
    props: [
      { key: "title", label: "Form Title", kind: "text", category: "content", placeholder: "Form Title" },
      { key: "description", label: "Form Description", kind: "text", category: "content", placeholder: "Fill in details" },
    ],
    events: [{ event: "submit", label: "On Form Submit" }],
    slots: [
      { key: "header", label: "Form Header" },
      { key: "content", label: "Form Fields" },
      { key: "footer", label: "Form Actions" },
    ],
  },
  tabs: {
    componentType: "tabs",
    props: [
      { key: "value", label: "Active Tab State", kind: "text", category: "input", twoWay: true, valueFormat: "string" },
      { key: "defaultValue", label: "Default Tab", kind: "text", category: "content", placeholder: "tab-1" },
      {
        key: "orientation",
        label: "Orientation",
        kind: "enum",
        category: "content",
        defaultValue: "horizontal",
        enumOptions: [
          { value: "horizontal", label: "Horizontal" },
          { value: "vertical", label: "Vertical" },
        ],
      },
    ],
    events: [{ event: "change", label: "On Tab Change" }],
    supportsExpandableItems: true,
    slots: [
      { key: "list", label: "Tabs List" },
      { key: "content", label: "Tabs Content" },
    ],
  },
  "tabs-list": {
    componentType: "tabs-list",
    props: [
      {
        key: "variant",
        label: "List Variant",
        kind: "enum",
        category: "content",
        defaultValue: "default",
        enumOptions: [
          { value: "default", label: "Default" },
          { value: "line", label: "Line" },
        ],
      },
    ],
    events: [],
    slots: [{ key: "content", label: "Tabs Triggers" }],
  },
  "tabs-trigger": {
    componentType: "tabs-trigger",
    props: [
      { key: "label", label: "Trigger Label", kind: "text", category: "content", placeholder: "Overview" },
      { key: "value", label: "Tab Value", kind: "text", category: "content", placeholder: "tab-1" },
      { key: "icon", label: "Icon Name", kind: "text", category: "content", placeholder: "Sparkles" },
      { key: "disabled", label: "Disabled", kind: "boolean", category: "content", defaultValue: false },
    ],
    events: [{ event: "click", label: "On Select" }],
  },
  "tabs-content": {
    componentType: "tabs-content",
    props: [
      { key: "value", label: "Tab Value", kind: "text", category: "content", placeholder: "tab-1" },
      { key: "label", label: "Fallback Text", kind: "text", category: "content", placeholder: "Tab content" },
    ],
    events: [],
    slots: [{ key: "content", label: "Panel Content" }],
  },
  accordion: {
    componentType: "accordion",
    props: [
      {
        key: "selectionMode",
        label: "Accordion Mode",
        kind: "enum",
        category: "content",
        defaultValue: "single",
        enumOptions: [
          { value: "single", label: "Single" },
          { value: "multiple", label: "Multiple" },
        ],
      },
      {
        key: "collapsible",
        label: "Collapsible",
        kind: "boolean",
        category: "content",
        defaultValue: true,
      },
      {
        key: "defaultValue",
        label: "Default Open Item",
        kind: "text",
        category: "content",
        placeholder: "acc-1",
      },
    ],
    events: [],
    slots: [{ key: "content", label: "Accordion Items" }],
    supportsExpandableItems: true,
  },
  "accordion-item": {
    componentType: "accordion-item",
    props: [
      { key: "value", label: "Item Value", kind: "text", category: "content", placeholder: "acc-1" },
      { key: "disabled", label: "Disabled", kind: "boolean", category: "content", defaultValue: false },
    ],
    events: [],
    slots: [{ key: "content", label: "Item Parts" }],
  },
  "accordion-trigger": {
    componentType: "accordion-trigger",
    props: [
      { key: "label", label: "Trigger Label", kind: "text", category: "content", placeholder: "Section 1" },
    ],
    events: [{ event: "click", label: "On Toggle" }],
  },
  "accordion-content": {
    componentType: "accordion-content",
    props: [
      { key: "label", label: "Fallback Text", kind: "text", category: "content", placeholder: "Accordion body" },
    ],
    events: [],
    slots: [{ key: "content", label: "Section Content" }],
  },
  collapsible: {
    componentType: "collapsible",
    props: [
      { key: "label", label: "Trigger Label", kind: "text", category: "content", placeholder: "Toggle details" },
      { key: "defaultOpen", label: "Default Open", kind: "boolean", category: "content", defaultValue: true },
      { key: "open", label: "Open State", kind: "boolean", category: "input", twoWay: true, valueFormat: "boolean" },
    ],
    events: [{ event: "openChange", label: "On Open Change" }],
    slots: [{ key: "content", label: "Collapsible Parts" }],
  },
  "collapsible-trigger": {
    componentType: "collapsible-trigger",
    props: [
      { key: "label", label: "Trigger Label", kind: "text", category: "content", placeholder: "Toggle details" },
    ],
    events: [{ event: "click", label: "On Toggle" }],
  },
  "collapsible-content": {
    componentType: "collapsible-content",
    props: [
      { key: "label", label: "Fallback Text", kind: "text", category: "content", placeholder: "Collapsible content" },
    ],
    events: [],
    slots: [{ key: "content", label: "Collapsible Content" }],
  },
  "scroll-area": {
    componentType: "scroll-area",
    props: [],
    events: [],
    slots: [{ key: "content", label: "Scrollable Content" }],
  },
  "resizable-panel-group": {
    componentType: "resizable-panel-group",
    props: [...COMMON_GUARD_PROPS],
    events: [],
    slots: [{ key: "content", label: "Panels & Handles" }],
  },
  "resizable-panel": {
    componentType: "resizable-panel",
    props: [...COMMON_GUARD_PROPS],
    events: [],
    slots: [{ key: "content", label: "Panel Content" }],
  },
  "resizable-handle": {
    componentType: "resizable-handle",
    props: [...COMMON_GUARD_PROPS],
    events: [],
  },
  item: {
    componentType: "item",
    props: [
      {
        key: "variant",
        label: "Variant",
        kind: "enum",
        category: "content",
        defaultValue: "default",
        enumOptions: [
          { value: "default", label: "Default" },
          { value: "outline", label: "Outline" },
          { value: "muted", label: "Muted" },
        ],
      },
      {
        key: "itemSize",
        label: "Size",
        kind: "enum",
        category: "content",
        defaultValue: "default",
        enumOptions: [
          { value: "default", label: "Default" },
          { value: "sm", label: "Small" },
          { value: "xs", label: "XS" },
        ],
      },
    ],
    events: [],
    slots: [{ key: "content", label: "Item Parts" }],
  },
  "item-group": {
    componentType: "item-group",
    props: [],
    events: [],
    slots: [{ key: "content", label: "Items" }],
  },
  "item-separator": {
    componentType: "item-separator",
    props: [],
    events: [],
  },
  "item-media": {
    componentType: "item-media",
    props: [
      {
        key: "variant",
        label: "Variant",
        kind: "enum",
        category: "content",
        defaultValue: "default",
        enumOptions: [
          { value: "default", label: "Default" },
          { value: "icon", label: "Icon" },
          { value: "image", label: "Image" },
        ],
      },
      { key: "icon", label: "Icon Name", kind: "text", category: "content", placeholder: "Sparkles" },
    ],
    events: [],
    slots: [{ key: "content", label: "Media Content" }],
  },
  "item-content": {
    componentType: "item-content",
    props: [],
    events: [],
    slots: [{ key: "content", label: "Content" }],
  },
  "item-title": {
    componentType: "item-title",
    props: [
      { key: "label", label: "Title", kind: "text", category: "content", placeholder: "Item Title" },
    ],
    events: [],
  },
  "item-description": {
    componentType: "item-description",
    props: [
      { key: "label", label: "Description", kind: "text", category: "content", placeholder: "Item description" },
    ],
    events: [],
  },
  "item-actions": {
    componentType: "item-actions",
    props: [],
    events: [],
    slots: [{ key: "content", label: "Actions" }],
  },
  "item-header": {
    componentType: "item-header",
    props: [],
    events: [],
    slots: [{ key: "content", label: "Header" }],
  },
  "item-footer": {
    componentType: "item-footer",
    props: [],
    events: [],
    slots: [{ key: "content", label: "Footer" }],
  },
  attachment: {
    componentType: "attachment",
    props: [
      {
        key: "attachmentState",
        label: "Upload State",
        kind: "enum",
        category: "content",
        defaultValue: "done",
        enumOptions: [
          { value: "done", label: "Done" },
          { value: "idle", label: "Idle" },
          { value: "uploading", label: "Uploading" },
          { value: "processing", label: "Processing" },
          { value: "error", label: "Error" },
        ],
      },
      {
        key: "attachmentSize",
        label: "Size",
        kind: "enum",
        category: "content",
        defaultValue: "default",
        enumOptions: [
          { value: "default", label: "Default" },
          { value: "sm", label: "Small" },
          { value: "xs", label: "XS" },
        ],
      },
      {
        key: "orientation",
        label: "Orientation",
        kind: "enum",
        category: "content",
        defaultValue: "horizontal",
        enumOptions: [
          { value: "horizontal", label: "Horizontal" },
          { value: "vertical", label: "Vertical" },
        ],
      },
    ],
    events: [],
    slots: [{ key: "content", label: "Attachment Parts" }],
  },
  "attachment-group": {
    componentType: "attachment-group",
    props: [],
    events: [],
    slots: [{ key: "content", label: "Attachments" }],
  },
  "attachment-media": {
    componentType: "attachment-media",
    props: [
      {
        key: "variant",
        label: "Variant",
        kind: "enum",
        category: "content",
        defaultValue: "icon",
        enumOptions: [
          { value: "icon", label: "Icon" },
          { value: "image", label: "Image" },
        ],
      },
      { key: "icon", label: "Icon Name", kind: "text", category: "content", placeholder: "FileText" },
      { key: "src", label: "Image URL", kind: "asset", category: "content", placeholder: "https://..." },
    ],
    events: [],
    slots: [{ key: "content", label: "Media Content" }],
  },
  "attachment-content": {
    componentType: "attachment-content",
    props: [],
    events: [],
    slots: [{ key: "content", label: "Content" }],
  },
  "attachment-title": {
    componentType: "attachment-title",
    props: [
      { key: "label", label: "Title", kind: "text", category: "content", placeholder: "sales-dashboard.pdf" },
    ],
    events: [],
  },
  "attachment-description": {
    componentType: "attachment-description",
    props: [
      { key: "label", label: "Description", kind: "text", category: "content", placeholder: "PDF · 2.4 MB" },
    ],
    events: [],
  },
  "attachment-actions": {
    componentType: "attachment-actions",
    props: [],
    events: [],
    slots: [{ key: "content", label: "Actions" }],
  },
  "attachment-action": {
    componentType: "attachment-action",
    props: [
      { key: "icon", label: "Icon Name", kind: "text", category: "content", placeholder: "X" },
      { key: "label", label: "Aria Label", kind: "text", category: "content", placeholder: "Remove file" },
      {
        key: "buttonSize",
        label: "Size",
        kind: "enum",
        category: "content",
        defaultValue: "icon",
        enumOptions: [
          { value: "icon", label: "Icon XS" },
          { value: "sm", label: "Small" },
          { value: "default", label: "Default" },
        ],
      },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "click", label: "On Click" }],
  },
  "attachment-trigger": {
    componentType: "attachment-trigger",
    props: [
      { key: "label", label: "Aria Label", kind: "text", category: "content", placeholder: "Open attachment" },
      { key: "href", label: "Link URL", kind: "text", category: "content", placeholder: "https://..." },
    ],
    events: [{ event: "click", label: "On Activate" }],
  },
  dialog: {
    componentType: "dialog",
    props: [
      { key: "triggerLabel", label: "Trigger Label", kind: "text", category: "content", placeholder: "Open Dialog" },
      { key: "title", label: "Dialog Title", kind: "text", category: "content", placeholder: "Dialog Title" },
      { key: "description", label: "Dialog Description", kind: "text", category: "content", placeholder: "Dialog description" },
    ],
    events: [{ event: "openChange", label: "On Open Change" }],
    slots: [{ key: "overlay", label: "Dialog Body" }],
  },
  "alert-dialog": {
    componentType: "alert-dialog",
    props: [
      { key: "triggerLabel", label: "Trigger Label", kind: "text", category: "content", placeholder: "Delete Item" },
      { key: "title", label: "Confirm Title", kind: "text", category: "content", placeholder: "Are you sure?" },
      { key: "description", label: "Confirm Description", kind: "text", category: "content", placeholder: "This action cannot be undone." },
    ],
    events: [
      { event: "click", label: "On Confirm Action" },
      { event: "openChange", label: "On Open Change" },
    ],
    slots: [{ key: "overlay", label: "Extra Content" }],
  },
  sheet: {
    componentType: "sheet",
    props: [
      { key: "triggerLabel", label: "Trigger Label", kind: "text", category: "content", placeholder: "Open Sheet" },
      { key: "title", label: "Sheet Title", kind: "text", category: "content", placeholder: "Sheet Title" },
      { key: "description", label: "Sheet Description", kind: "text", category: "content", placeholder: "Slide-over panel" },
    ],
    events: [{ event: "openChange", label: "On Open Change" }],
    slots: [{ key: "overlay", label: "Sheet Content" }],
  },
  drawer: {
    componentType: "drawer",
    props: [
      { key: "triggerLabel", label: "Trigger Label", kind: "text", category: "content", placeholder: "Open Drawer" },
      { key: "title", label: "Drawer Title", kind: "text", category: "content", placeholder: "Drawer Title" },
      { key: "description", label: "Drawer Description", kind: "text", category: "content", placeholder: "Bottom drawer panel" },
    ],
    events: [{ event: "openChange", label: "On Open Change" }],
    slots: [{ key: "overlay", label: "Drawer Content" }],
  },
  popover: {
    componentType: "popover",
    props: [
      { key: "triggerLabel", label: "Trigger Label", kind: "text", category: "content", placeholder: "Open Popover" },
      { key: "title", label: "Popover Title", kind: "text", category: "content", placeholder: "Popover" },
      { key: "description", label: "Popover Description", kind: "text", category: "content", placeholder: "Set the dimensions for the layer." },
    ],
    events: [{ event: "openChange", label: "On Open Change" }],
    slots: [{ key: "overlay", label: "Popover Content" }],
  },
  "popover-trigger": {
    componentType: "popover-trigger",
    props: [
      { key: "label", label: "Trigger Label", kind: "text", category: "content", placeholder: "Open Popover" },
    ],
    events: [],
  },
  "popover-content": {
    componentType: "popover-content",
    props: [],
    events: [],
    slots: [{ key: "content", label: "Popover Body" }],
  },
  "popover-header": {
    componentType: "popover-header",
    props: [
      { key: "title", label: "Header Title", kind: "text", category: "content", placeholder: "Dimensions" },
      { key: "description", label: "Header Description", kind: "text", category: "content", placeholder: "Set the dimensions for the layer." },
    ],
    events: [],
    slots: [{ key: "content", label: "Header Elements" }],
  },
  "popover-title": {
    componentType: "popover-title",
    props: [
      { key: "text", label: "Title Text", kind: "text", category: "content", placeholder: "Dimensions" },
    ],
    events: [],
  },
  "popover-description": {
    componentType: "popover-description",
    props: [
      { key: "text", label: "Description Text", kind: "text", category: "content", placeholder: "Set the dimensions for the layer." },
    ],
    events: [],
  },
  "overlay-header": {
    componentType: "overlay-header",
    props: [
      { key: "title", label: "Header Title", kind: "text", category: "content", placeholder: "Title" },
      { key: "description", label: "Header Description", kind: "text", category: "content", placeholder: "Description text here." },
    ],
    events: [],
    slots: [{ key: "content", label: "Header Elements" }],
  },
  "overlay-title": {
    componentType: "overlay-title",
    props: [
      { key: "text", label: "Title Text", kind: "text", category: "content", placeholder: "Title" },
    ],
    events: [],
  },
  "overlay-description": {
    componentType: "overlay-description",
    props: [
      { key: "text", label: "Description Text", kind: "text", category: "content", placeholder: "Description text here." },
    ],
    events: [],
  },
  "hover-card": {
    componentType: "hover-card",
    props: [
      { key: "triggerLabel", label: "Trigger Label", kind: "text", category: "content", placeholder: "@username" },
      { key: "title", label: "Card Title", kind: "text", category: "content", placeholder: "Profile Preview" },
      { key: "description", label: "Card Summary", kind: "text", category: "content", placeholder: "Quick preview on hover" },
    ],
    events: [],
    slots: [{ key: "overlay", label: "Hover Card Content" }],
  },
  tooltip: {
    componentType: "tooltip",
    props: [
      { key: "triggerLabel", label: "Trigger Label", kind: "text", category: "content", placeholder: "Hover me" },
      { key: "description", label: "Tooltip Text", kind: "text", category: "content", placeholder: "Helpful tooltip copy" },
    ],
    events: [],
  },
  "dropdown-menu": {
    componentType: "dropdown-menu",
    props: [
      { key: "triggerLabel", label: "Menu Trigger", kind: "text", category: "content", placeholder: "Actions" },
    ],
    events: [{ event: "select", label: "On Menu Item Select" }],
    supportsOptions: true,
    slots: [{ key: "overlay", label: "Custom Menu Body" }],
  },
  menubar: {
    componentType: "menubar",
    props: [...COMMON_GUARD_PROPS],
    events: [],
    slots: [{ key: "content", label: "Menus" }],
  },
  "menubar-menu": {
    componentType: "menubar-menu",
    props: [{ key: "value", label: "Menu Value", kind: "text", category: "content", placeholder: "file" }],
    events: [],
    slots: [
      { key: "trigger", label: "Trigger" },
      { key: "content", label: "Menu Content" },
    ],
  },
  "menubar-trigger": {
    componentType: "menubar-trigger",
    props: [
      { key: "label", label: "Trigger Label", kind: "text", category: "content", placeholder: "File" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [],
  },
  "menubar-content": {
    componentType: "menubar-content",
    props: [...COMMON_GUARD_PROPS],
    events: [],
    slots: [{ key: "content", label: "Menu Items" }],
  },
  "menubar-group": {
    componentType: "menubar-group",
    props: [...COMMON_GUARD_PROPS],
    events: [],
    slots: [{ key: "content", label: "Group Items" }],
  },
  "menubar-label": {
    componentType: "menubar-label",
    props: [
      { key: "label", label: "Label", kind: "text", category: "content", placeholder: "Section" },
      { key: "inset", label: "Inset", kind: "boolean", category: "content", defaultValue: false },
    ],
    events: [],
  },
  "menubar-item": {
    componentType: "menubar-item",
    props: [
      { key: "label", label: "Item Label", kind: "text", category: "content", placeholder: "New Tab" },
      { key: "shortcut", label: "Shortcut", kind: "text", category: "content", placeholder: "⌘T" },
      { key: "inset", label: "Inset", kind: "boolean", category: "content", defaultValue: false },
      {
        key: "variant",
        label: "Variant",
        kind: "enum",
        category: "content",
        defaultValue: "default",
        enumOptions: [
          { value: "default", label: "Default" },
          { value: "destructive", label: "Destructive" },
        ],
      },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "click", label: "On Select" }],
  },
  "menubar-checkbox-item": {
    componentType: "menubar-checkbox-item",
    props: [
      { key: "label", label: "Item Label", kind: "text", category: "content", placeholder: "Show Bookmarks Bar" },
      { key: "checked", label: "Checked State", kind: "boolean", category: "input", twoWay: true, valueFormat: "boolean", defaultValue: false },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "change", label: "On Checked Change" }],
  },
  "menubar-radio-group": {
    componentType: "menubar-radio-group",
    props: [
      { key: "value", label: "Selected Value", kind: "text", category: "input", twoWay: true, valueFormat: "string" },
    ],
    events: [{ event: "change", label: "On Value Change" }],
    slots: [{ key: "content", label: "Radio Items" }],
  },
  "menubar-radio-item": {
    componentType: "menubar-radio-item",
    props: [
      { key: "label", label: "Item Label", kind: "text", category: "content", placeholder: "Option" },
      { key: "value", label: "Item Value", kind: "text", category: "content", placeholder: "option-1" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [],
  },
  "menubar-separator": {
    componentType: "menubar-separator",
    props: [],
    events: [],
  },
  "menubar-shortcut": {
    componentType: "menubar-shortcut",
    props: [
      { key: "label", label: "Shortcut Text", kind: "text", category: "content", placeholder: "⌘T" },
    ],
    events: [],
  },
  "menubar-sub": {
    componentType: "menubar-sub",
    props: [],
    events: [],
    slots: [
      { key: "trigger", label: "Sub Trigger" },
      { key: "content", label: "Sub Content" },
    ],
  },
  "menubar-sub-trigger": {
    componentType: "menubar-sub-trigger",
    props: [
      { key: "label", label: "Label", kind: "text", category: "content", placeholder: "Share" },
      { key: "inset", label: "Inset", kind: "boolean", category: "content", defaultValue: false },
    ],
    events: [],
  },
  "menubar-sub-content": {
    componentType: "menubar-sub-content",
    props: [],
    events: [],
    slots: [{ key: "content", label: "Submenu Items" }],
  },
  breadcrumb: {
    componentType: "breadcrumb",
    props: [],
    events: [],
    supportsOptions: true,
  },
  pagination: {
    componentType: "pagination",
    props: [
      { key: "page", label: "Current Page", kind: "number", category: "input", twoWay: true, valueFormat: "number", defaultValue: 1 },
      { key: "totalPages", label: "Total Pages", kind: "number", category: "content", defaultValue: 5 },
    ],
    events: [{ event: "change", label: "On Page Change" }],
  },
  "model-selector": {
    componentType: "model-selector",
    props: [
      { key: "placeholder", label: "Prompt Placeholder", kind: "text", category: "content", placeholder: "Ask the agent to change your code..." },
      {
        key: "selectedModel",
        label: "Default Model",
        kind: "enum",
        category: "content",
        defaultValue: "gpt-5",
        enumOptions: [
          { value: "gpt-5", label: "GPT-5" },
          { value: "gpt-5-mini", label: "GPT-5 mini" },
          { value: "claude-sonnet-4-5", label: "Claude Sonnet 4.5" },
          { value: "claude-haiku-4-5", label: "Claude Haiku 4.5" },
        ],
      },
      {
        key: "reasoningEffort",
        label: "Reasoning Effort",
        kind: "enum",
        category: "content",
        defaultValue: "medium",
        enumOptions: [
          { value: "low", label: "Low" },
          { value: "medium", label: "Medium" },
          { value: "high", label: "High" },
        ],
      },
      { key: "value", label: "Prompt Text", kind: "text", category: "input", twoWay: true, valueFormat: "string" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "submit", label: "On Send Prompt" }],
    slots: [{ key: "content", label: "Model Selector Parts" }],
  },
  reasoning: {
    componentType: "reasoning",
    props: [
      { key: "reasoningStreaming", label: "Streaming", kind: "boolean", category: "content", defaultValue: false },
      { key: "reasoningDuration", label: "Duration", kind: "text", category: "content", placeholder: "4s" },
      { key: "reasoningDefaultOpen", label: "Default Open", kind: "boolean", category: "content", defaultValue: true },
    ],
    events: [{ event: "change", label: "On Open Change" }],
    slots: [{ key: "content", label: "Reasoning Parts" }],
  },
  "trace-collapsible": {
    componentType: "trace-collapsible",
    props: [
      { key: "reasoningDefaultOpen", label: "Default Open", kind: "boolean", category: "content", defaultValue: true },
    ],
    events: [{ event: "change", label: "On Open Change" }],
    slots: [{ key: "content", label: "Collapsible Parts" }],
  },
  "trace-line": {
    componentType: "trace-line",
    props: [
      {
        key: "traceStatus",
        label: "Status",
        kind: "enum",
        category: "content",
        defaultValue: "done",
        enumOptions: [
          { value: "done", label: "Done" },
          { value: "running", label: "Running" },
          { value: "error", label: "Error" },
        ],
      },
    ],
    events: [],
    slots: [{ key: "content", label: "Line Parts" }],
  },
  "trace-icon": {
    componentType: "trace-icon",
    props: [
      { key: "icon", label: "Icon", kind: "text", category: "content", placeholder: "CircleCheck" },
    ],
    events: [],
  },
  "trace-title": {
    componentType: "trace-title",
    props: [
      { key: "text", label: "Title", kind: "text", category: "content", placeholder: "Thought" },
    ],
    events: [],
  },
  "trace-description": {
    componentType: "trace-description",
    props: [
      { key: "text", label: "Duration / Description", kind: "text", category: "content", placeholder: "4s" },
    ],
    events: [],
  },
  "trace-content": {
    componentType: "trace-content",
    props: [
      { key: "text", label: "Thinking Text", kind: "text", category: "content", placeholder: "Let me inspect the codebase first..." },
    ],
    events: [],
  },
  topbar: {
    componentType: "topbar",
    props: [
      { key: "topbarTitle", label: "Brand Title", kind: "text", category: "content", placeholder: "My App" },
      { key: "showAuthButtons", label: "Show Auth Buttons", kind: "boolean", category: "content", defaultValue: true },
    ],
    events: [],
    supportsOptions: true,
  },
  sidebar: {
    componentType: "sidebar",
    props: [
      { key: "sidebarTitle", label: "Sidebar Title", kind: "text", category: "content", placeholder: "Workspace" },
      { key: "sidebarSubtitle", label: "Subtitle", kind: "text", category: "content", placeholder: "Enterprise" },
      {
        key: "sidebarVariant",
        label: "Variant",
        kind: "enum",
        category: "content",
        defaultValue: "sidebar",
        enumOptions: [
          { value: "sidebar", label: "Sidebar" },
          { value: "floating", label: "Floating" },
          { value: "inset", label: "Inset" },
        ],
      },
      {
        key: "sidebarSide",
        label: "Side",
        kind: "enum",
        category: "content",
        defaultValue: "left",
        enumOptions: [
          { value: "left", label: "Left" },
          { value: "right", label: "Right" },
        ],
      },
      {
        key: "sidebarCollapsible",
        label: "Collapsible",
        kind: "enum",
        category: "content",
        defaultValue: "icon",
        enumOptions: [
          { value: "icon", label: "Icon" },
          { value: "offcanvas", label: "Offcanvas" },
          { value: "none", label: "None" },
        ],
      },
      { key: "sidebarShowSearch", label: "Show Search Input", kind: "boolean", category: "content", defaultValue: false },
      { key: "sidebarShowTrigger", label: "Show Trigger", kind: "boolean", category: "content", defaultValue: true },
      { key: "sidebarShowRail", label: "Show Rail", kind: "boolean", category: "content", defaultValue: true },
    ],
    events: [],
  },
  "sidebar-group": {
    componentType: "sidebar-group",
    props: [
      { key: "sidebarGroupLabel", label: "Group Label", kind: "text", category: "content", defaultValue: "Group", placeholder: "Navigation" },
      { key: "sidebarGroupCollapsible", label: "Collapsible", kind: "boolean", category: "content", defaultValue: false },
    ],
    events: [],
    slots: [{ key: "content", label: "Group Content", description: "Sidebar items, text, inputs, buttons, or any Studio component" }],
  },
  "sidebar-item": {
    componentType: "sidebar-item",
    props: [
      { key: "label", label: "Label", kind: "text", category: "content", defaultValue: "Menu Item" },
      { key: "sidebarItemLink", label: "Link / Route", kind: "text", category: "content", defaultValue: "#", placeholder: "/dashboard" },
      { key: "sidebarItemIcon", label: "Icon Name", kind: "text", category: "content", defaultValue: "FileText", placeholder: "LayoutDashboard" },
      { key: "sidebarItemBadge", label: "Badge", kind: "text", category: "content", placeholder: "New" },
      { key: "sidebarItemActive", label: "Active", kind: "boolean", category: "content", defaultValue: false },
      ...COMMON_GUARD_PROPS,
    ],
    events: [
      { event: "click", label: "On Click" },
    ],
  },
  "sidebar-trigger": {
    componentType: "sidebar-trigger",
    props: [
      { key: "label", label: "Tooltip / Label", kind: "text", category: "content", defaultValue: "Toggle Sidebar" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [
      { event: "click", label: "On Click" },
    ],
  },
  chat: {
    componentType: "chat",
    props: [
      { key: "chatTitle", label: "Chat Title", kind: "text", category: "content", placeholder: "AI Assistant" },
      { key: "placeholder", label: "Input Placeholder", kind: "text", category: "content", placeholder: "Ask anything..." },
      { key: "chatEmptyTitle", label: "Empty Title", kind: "text", category: "content", placeholder: "Start a conversation" },
      { key: "chatEmptyDescription", label: "Empty Description", kind: "text", category: "content", placeholder: "Send a message to begin." },
      { key: "chatShowAvatars", label: "Show Avatars", kind: "boolean", category: "content", defaultValue: true },
      { key: "chatAutoScroll", label: "Auto Scroll", kind: "boolean", category: "content", defaultValue: true },
      { key: "messages", label: "Messages Array", kind: "array", category: "input" },
      { key: "value", label: "Input Draft", kind: "text", category: "input", twoWay: true, valueFormat: "string" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "submit", label: "On Send Message" }],
    slots: [{ key: "content", label: "Chat Parts" }],
  },
  "chat-header": {
    componentType: "chat-header",
    props: [
      { key: "label", label: "Title", kind: "text", category: "content", placeholder: "Chat" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [],
    slots: [{ key: "content", label: "Header Content" }],
  },
  "message-scroller": {
    componentType: "message-scroller",
    props: [
      { key: "chatAutoScroll", label: "Auto Scroll", kind: "boolean", category: "content", defaultValue: true },
      { key: "messages", label: "Messages Array", kind: "array", category: "input" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [],
    slots: [{ key: "content", label: "Messages" }],
  },
  "chat-message": {
    componentType: "chat-message",
    props: [
      { key: "label", label: "Message Text", kind: "text", category: "content", placeholder: "Hello! How can I help?" },
      {
        key: "variant",
        label: "Role",
        kind: "enum",
        category: "content",
        defaultValue: "assistant",
        enumOptions: [
          { value: "assistant", label: "Assistant" },
          { value: "user", label: "User" },
        ],
      },
      { key: "chatShowAvatars", label: "Show Avatar", kind: "boolean", category: "content", defaultValue: true },
      ...COMMON_GUARD_PROPS,
    ],
    events: [],
    slots: [{ key: "content", label: "Message Content" }],
  },
  "chat-input": {
    componentType: "chat-input",
    props: [
      { key: "placeholder", label: "Placeholder", kind: "text", category: "content", placeholder: "Ask anything..." },
      { key: "value", label: "Input Draft", kind: "text", category: "input", twoWay: true, valueFormat: "string" },
      ...COMMON_GUARD_PROPS,
    ],
    events: [{ event: "submit", label: "On Send Message" }],
    slots: [{ key: "content", label: "Input Content" }],
  },
};

export function getPrimitiveBindingSchema(
  componentType: ComponentBindingType,
): PrimitiveBindingSchema {
  return (
    PRIMITIVE_BINDING_SCHEMAS[componentType] || {
      componentType,
      props: [
        { key: "label", label: "Label", kind: "text", category: "content" },
        { key: "value", label: "Value", kind: "text", category: "input", twoWay: true, valueFormat: "string" },
        ...COMMON_GUARD_PROPS,
      ],
      events: [{ event: "click", label: "On Click" }],
    }
  );
}

/**
 * Resolves a component node's binding for a given prop key, seamlessly falling back
 * to legacy flat fields on StudioComponentNode & ComponentPropMappings.
 */
export function resolveNodeBinding(
  node: StudioComponentNode,
  propKey: string,
): StudioBindingSource | undefined {
  const explicit = node.bindings?.[propKey];
  if (explicit) return explicit;

  const pm = node.propMappings || {};

  switch (propKey) {
    case "label":
    case "text":
      if (
        (node.componentType === "text" || node.componentType === "badge") &&
        node.valueStateName
      ) {
        return {
          kind: "state",
          stateName: node.valueStateName,
          storeName: node.valueStoreName,
          sourceType: node.valueSourceType,
        };
      }
      if (pm.labelBinding) {
        if (pm.labelMode === "inline") {
          return { kind: "static", value: pm.labelBinding };
        }
        if (pm.labelMode === "expression") {
          return { kind: "expression", expr: pm.labelBinding };
        }
        return {
          kind: "state",
          stateName: pm.labelBinding,
          storeName: pm.labelStoreName,
        };
      }
      if (node.label || node.name) {
        return { kind: "static", value: node.label || node.name };
      }
      return undefined;

    case "title":
      if (pm.titleBinding) {
        return { kind: "state", stateName: pm.titleBinding, storeName: pm.titleStoreName };
      }
      if (pm.alertTitle) {
        return { kind: "static", value: pm.alertTitle };
      }
      if (node.overlayConfig?.title) {
        return { kind: "static", value: node.overlayConfig.title };
      }
      if (node.label || node.name) {
        return { kind: "static", value: node.label || node.name };
      }
      return undefined;

    case "description":
      if (pm.descriptionBinding) {
        return { kind: "state", stateName: pm.descriptionBinding, storeName: pm.descriptionStoreName };
      }
      if (node.overlayConfig?.description) {
        return { kind: "static", value: node.overlayConfig.description };
      }
      if (node.description) {
        return { kind: "static", value: node.description };
      }
      return undefined;

    case "triggerLabel":
      if (node.overlayConfig?.triggerLabel) {
        return { kind: "static", value: node.overlayConfig.triggerLabel };
      }
      if (node.label || node.name) {
        return { kind: "static", value: node.label || node.name };
      }
      return undefined;

    case "placeholder":
      if (pm.placeholder || node.placeholder) {
        return { kind: "static", value: pm.placeholder || node.placeholder || "" };
      }
      return undefined;

    case "inputType":
      return { kind: "static", value: pm.inputType || "text" };

    case "hasLabel":
      return { kind: "static", value: pm.hasLabel ?? false };

    case "buttonSize": {
      const extraSize = pm.extraProps?.size;
      if (extraSize) {
        if (extraSize.mode === "store_var" && extraSize.value) {
          return {
            kind: "state",
            stateName: extraSize.value,
            storeName: extraSize.storeName,
            sourceType: extraSize.storeName ? "store" : "local",
          };
        }
        if (extraSize.mode === "expression" && extraSize.value) {
          return { kind: "expression", expr: extraSize.value };
        }
        if (extraSize.mode === "inline" && extraSize.value) {
          return { kind: "static", value: extraSize.value };
        }
      }
      return { kind: "static", value: pm.buttonSize || "default" };
    }

    case "variant": {
      const extraVar = pm.extraProps?.variant;
      if (extraVar) {
        if (extraVar.mode === "store_var" && extraVar.value) {
          return {
            kind: "state",
            stateName: extraVar.value,
            storeName: extraVar.storeName,
            sourceType: extraVar.storeName ? "store" : "local",
          };
        }
        if (extraVar.mode === "expression" && extraVar.value) {
          return { kind: "expression", expr: extraVar.value };
        }
        if (extraVar.mode === "inline" && extraVar.value) {
          return { kind: "static", value: extraVar.value };
        }
      }
      return node.variant ? { kind: "static", value: node.variant } : undefined;
    }

    case "icon": {
      const extraIcon = pm.extraProps?.icon;
      if (extraIcon) {
        if (extraIcon.mode === "store_var" && extraIcon.value) {
          return {
            kind: "state",
            stateName: extraIcon.value,
            storeName: extraIcon.storeName,
            sourceType: extraIcon.storeName ? "store" : "local",
          };
        }
        if (extraIcon.mode === "expression" && extraIcon.value) {
          return { kind: "expression", expr: extraIcon.value };
        }
        if (extraIcon.mode === "inline" && extraIcon.value) {
          return { kind: "static", value: extraIcon.value };
        }
      }
      return pm.icon ? { kind: "static", value: pm.icon } : undefined;
    }

    case "iconPosition": {
      const extraPos = pm.extraProps?.iconPosition;
      if (extraPos?.mode === "inline" && extraPos.value) {
        return { kind: "static", value: extraPos.value };
      }
      return pm.iconPosition ? { kind: "static", value: pm.iconPosition } : undefined;
    }

    case "cardSize":
      return { kind: "static", value: pm.cardSize || "default" };

    case "href":
      return node.href ? { kind: "static", value: node.href } : undefined;

    case "src":
      if (pm.avatarSrc) {
        return { kind: "static", value: pm.avatarSrc };
      }
      return node.src ? { kind: "static", value: node.src } : undefined;

    case "alt":
      return node.alt ? { kind: "static", value: node.alt } : undefined;

    case "fallback":
      if (pm.avatarFallback) {
        return { kind: "static", value: pm.avatarFallback };
      }
      if (node.label || node.name) {
        return { kind: "static", value: (node.label || node.name).slice(0, 2).toUpperCase() };
      }
      return undefined;

    case "value":
    case "checked":
    case "pressed":
    case "open":
    case "rows":
    case "page": {
      const stateName =
        node.valueStateName ||
        pm.valueBinding ||
        pm.checkedBinding ||
        pm.progressValueBinding;
      const storeName =
        node.valueStoreName ||
        pm.valueStoreName ||
        pm.checkedStoreName ||
        pm.progressValueStoreName;
      if (stateName) {
        return {
          kind: "state",
          stateName,
          storeName,
          sourceType: storeName ? "store" : node.valueSourceType || "local",
        };
      }
      if (pm.defaultValue !== undefined) {
        return { kind: "static", value: pm.defaultValue };
      }
      return undefined;
    }

    case "disabled":
      if (node.disabledStateName || pm.disabledBinding) {
        return {
          kind: "state",
          stateName: node.disabledStateName || pm.disabledBinding || "",
          storeName: node.disabledStoreName || pm.disabledStoreName,
        };
      }
      if (pm.extraProps?.disabled) {
        const extraDis = pm.extraProps.disabled;
        if (extraDis.mode === "store_var" && extraDis.value) {
          return {
            kind: "state",
            stateName: extraDis.value,
            storeName: extraDis.storeName,
            sourceType: extraDis.storeName ? "store" : "local",
          };
        }
        if (extraDis.mode === "expression" && extraDis.value) {
          return { kind: "expression", expr: extraDis.value };
        }
        if (extraDis.mode === "inline") {
          return { kind: "static", value: extraDis.value !== "false" };
        }
      }
      if (pm.disabled !== undefined) {
        return { kind: "static", value: pm.disabled };
      }
      return undefined;

    case "readOnly":
      if (pm.readOnlyBinding) {
        return {
          kind: "state",
          stateName: pm.readOnlyBinding,
          storeName: pm.readOnlyStoreName,
        };
      }
      if (pm.readOnly !== undefined) {
        return { kind: "static", value: pm.readOnly };
      }
      return undefined;

    case "loading":
      if (node.loadingStateName) {
        return {
          kind: "state",
          stateName: node.loadingStateName,
          storeName: node.loadingStoreName,
        };
      }
      if (pm.extraProps?.loading) {
        const extraLoad = pm.extraProps.loading;
        if (extraLoad.mode === "store_var" && extraLoad.value) {
          return {
            kind: "state",
            stateName: extraLoad.value,
            storeName: extraLoad.storeName,
            sourceType: extraLoad.storeName ? "store" : "local",
          };
        }
        if (extraLoad.mode === "expression" && extraLoad.value) {
          return { kind: "expression", expr: extraLoad.value };
        }
        if (extraLoad.mode === "inline") {
          return { kind: "static", value: extraLoad.value !== "false" };
        }
      }
      return undefined;

    case "topbarTitle":
      return { kind: "static", value: pm.topbarTitle || node.label || node.name || "App" };
    case "showAuthButtons":
      return { kind: "static", value: pm.showAuthButtons ?? true };
    case "sidebarTitle":
      return { kind: "static", value: pm.sidebarTitle || node.label || node.name || "Navigation" };
    case "sidebarSubtitle":
      return { kind: "static", value: pm.sidebarSubtitle || "" };
    case "sidebarVariant":
      return {
        kind: "static",
        value: pm.sidebarVariant || (node.variant === "floating" || node.variant === "inset" ? node.variant : "sidebar"),
      };
    case "sidebarSide":
      return { kind: "static", value: pm.sidebarSide || "left" };
    case "sidebarCollapsible":
      return { kind: "static", value: pm.sidebarCollapsible || "icon" };
    case "sidebarShowSearch":
      return { kind: "static", value: pm.sidebarShowSearch ?? false };
    case "sidebarShowTrigger":
      return { kind: "static", value: pm.sidebarShowTrigger ?? true };
    case "sidebarShowRail":
      return { kind: "static", value: pm.sidebarShowRail ?? true };
    case "sidebarGroupLabel":
      return { kind: "static", value: pm.sidebarGroupLabel ?? node.label ?? node.name ?? "Group" };
    case "sidebarGroupCollapsible":
      return { kind: "static", value: pm.sidebarGroupCollapsible ?? false };
    case "sidebarItemLink":
      return { kind: "static", value: pm.sidebarItemLink ?? node.href ?? "#" };
    case "sidebarItemIcon":
      return { kind: "static", value: pm.sidebarItemIcon ?? "FileText" };
    case "sidebarItemBadge":
      return { kind: "static", value: pm.sidebarItemBadge ?? "" };
    case "sidebarItemActive":
      return { kind: "static", value: pm.sidebarItemActive ?? false };
    case "showPercent":
      return { kind: "static", value: pm.showPercent ?? true };
    case "iconSize":
      return pm.iconSize !== undefined ? { kind: "static", value: pm.iconSize } : undefined;
    case "iconStrokeWidth":
      return pm.iconStrokeWidth !== undefined ? { kind: "static", value: pm.iconStrokeWidth } : undefined;

    default:
      return undefined;
  }
}

/**
 * Returns true when a variable/field type annotation represents an array/list
 * (e.g. "array", "string[]", "Array<User>", "list").
 */
export function isArrayLikeType(typeStr?: string): boolean {
  if (!typeStr) return false;
  const normalized = typeStr.trim().toLowerCase();
  if (!normalized) return false;
  return (
    normalized === "array" ||
    normalized === "list" ||
    normalized.endsWith("[]") ||
    normalized.startsWith("array<") ||
    normalized.startsWith("readonlyarray<") ||
    (normalized.startsWith("readonly ") && normalized.endsWith("[]"))
  );
}

const PRIMITIVE_SCALAR_TYPES = new Set([
  "string",
  "number",
  "int",
  "integer",
  "float",
  "double",
  "boolean",
  "bool",
  "date",
  "any",
  "unknown",
  "void",
  "null",
  "undefined",
  "never",
]);

/**
 * Returns true when a variable/field type annotation represents an object/interface
 * (e.g. "object", "record", "Record<string, any>", "{ name: string }", "User").
 */
export function isObjectLikeType(typeStr?: string): boolean {
  if (!typeStr) return false;
  const trimmed = typeStr.trim();
  if (!trimmed || isArrayLikeType(trimmed)) return false;
  const normalized = trimmed.toLowerCase();
  if (PRIMITIVE_SCALAR_TYPES.has(normalized)) return false;
  if (
    normalized === "object" ||
    normalized === "record" ||
    normalized.startsWith("record<") ||
    (trimmed.startsWith("{") && trimmed.endsWith("}"))
  ) {
    return true;
  }
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(trimmed);
}

/**
 * Extracts the element type name from an array type annotation (e.g. "User[]" -> "User",
 * "Array<User>" -> "User").
 */
export function extractArrayElementType(typeStr?: string): string | undefined {
  if (!typeStr) return undefined;
  const trimmed = typeStr.trim();
  if (trimmed.endsWith("[]")) {
    return trimmed.slice(0, -2).trim() || undefined;
  }
  const arrayMatch = trimmed.match(/^(?:ReadonlyArray|Array)<(.+)>$/);
  if (arrayMatch?.[1]) {
    return arrayMatch[1].trim() || undefined;
  }
  return undefined;
}

/**
 * Infers candidate dot-separated field paths for an object variable or an array of objects,
 * using itemSchema, matching CustomTypeItem definitions, or a JSON/object sample value.
 */
export function inferObjectFieldPaths(params: {
  typeStr?: string;
  sampleValue?: unknown;
  customTypes?: CustomTypeItem[];
  itemSchema?: Array<{ name: string; type: string }>;
}): string[] {
  const { typeStr, sampleValue, customTypes = [], itemSchema } = params;
  const paths: string[] = [];
  const seen = new Set<string>();
  const addPath = (p: string) => {
    const clean = p.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    paths.push(clean);
  };

  if (Array.isArray(itemSchema)) {
    for (const f of itemSchema) {
      if (f.name) addPath(f.name);
    }
  }

  const targetTypeName = extractArrayElementType(typeStr) || typeStr?.trim();
  const collectCustomTypeFields = (
    typeName: string | undefined,
    prefix: string,
    depth: number,
    visited: Set<string>,
  ) => {
    if (!typeName || depth > 2 || visited.has(typeName)) return;
    const matched = customTypes.find(
      (ct) => ct.name === typeName || ct.name.toLowerCase() === typeName.toLowerCase(),
    );
    if (!matched?.fields?.length) return;
    visited.add(typeName);
    for (const field of matched.fields) {
      if (!field.name) continue;
      const full = prefix ? `${prefix}.${field.name}` : field.name;
      addPath(full);
      if (field.type && isObjectLikeType(field.type) && !field.isArray) {
        collectCustomTypeFields(field.type, full, depth + 1, visited);
      }
    }
  };
  collectCustomTypeFields(targetTypeName, "", 0, new Set());

  let parsedSample = sampleValue;
  if (typeof parsedSample === "string") {
    const trimmed = parsedSample.trim();
    if (
      (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
      (trimmed.startsWith("[") && trimmed.endsWith("]"))
    ) {
      try {
        parsedSample = JSON.parse(trimmed);
      } catch {
        parsedSample = undefined;
      }
    } else {
      parsedSample = undefined;
    }
  }
  if (Array.isArray(parsedSample)) {
    parsedSample = parsedSample.find(
      (item) => item !== null && typeof item === "object" && !Array.isArray(item),
    );
  }
  const collectSampleFields = (obj: unknown, prefix: string, depth: number) => {
    if (!obj || typeof obj !== "object" || Array.isArray(obj) || depth > 2) return;
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const full = prefix ? `${prefix}.${k}` : k;
      addPath(full);
      if (v && typeof v === "object" && !Array.isArray(v)) {
        collectSampleFields(v, full, depth + 1);
      }
    }
  };
  collectSampleFields(parsedSample, "", 0);

  return paths;
}

/**
 * Finds all enclosing repeat configurations for a given nodeId
 * (including inside component slots and the node itself when it repeats)
 * so bindings can reference `itemAlias`.
 */
export function findEnclosingRepeatConfigs(
  root: StudioNode,
  targetNodeId: string,
): StudioRepeatConfig[] {
  const path: StudioNode[] = [];

  const dfs = (cur: StudioNode): boolean => {
    path.push(cur);
    if (cur.id === targetNodeId) return true;
    if (cur.nodeType === "frame") {
      for (const c of cur.children) {
        if (dfs(c)) return true;
      }
    } else if (cur.nodeType === "component" && cur.slots) {
      for (const slotFrame of Object.values(cur.slots)) {
        if (dfs(slotFrame)) return true;
      }
    }
    path.pop();
    return false;
  };

  if (!dfs(root)) return [];
  return path
    .filter((n) => n.repeat?.enabled && n.repeat.arrayStateName)
    .map((n) => n.repeat as StudioRepeatConfig);
}

export function getComponentSlotFrames(node: StudioComponentNode): StudioFrameNode[] {
  return node.slots ? Object.values(node.slots) : [];
}
