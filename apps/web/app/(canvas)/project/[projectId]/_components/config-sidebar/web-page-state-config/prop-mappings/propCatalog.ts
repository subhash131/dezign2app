import { StateRenderComponent } from "@/types/canvas";

export type PropCatalogCategory = "component" | "style" | "aria" | "data" | "dom";

export type PropCatalogValueType = "string" | "boolean" | "number" | "enum" | "json";

export interface PropCatalogEntry {
  key: string;
  label: string;
  category: PropCatalogCategory;
  valueType: PropCatalogValueType;
  defaultValue?: string;
  enumOptions?: Array<{ value: string; label: string }>;
  placeholder?: string;
  description?: string;
}

const STYLE_PROPS: PropCatalogEntry[] = [
  {
    key: "className",
    label: "CSS / Tailwind Class",
    category: "style",
    valueType: "string",
    placeholder: "e.g. w-full justify-between font-semibold",
    description: "Tailwind or custom CSS class names merged onto the element.",
  },
  {
    key: "style",
    label: "Inline Style Object",
    category: "style",
    valueType: "json",
    defaultValue: "{}",
    placeholder: 'e.g. { "minWidth": "140px" }',
    description: "React inline style object (JSON or JS expression).",
  },
];

const ARIA_AND_DOM_PROPS: PropCatalogEntry[] = [
  {
    key: "id",
    label: "DOM Element ID",
    category: "dom",
    valueType: "string",
    placeholder: "e.g. submit-action-btn",
  },
  {
    key: "title",
    label: "Tooltip Title",
    category: "dom",
    valueType: "string",
    placeholder: "Native hover tooltip text",
  },
  {
    key: "tabIndex",
    label: "Tab Index",
    category: "dom",
    valueType: "number",
    defaultValue: "0",
    placeholder: "0 or -1",
  },
  {
    key: "role",
    label: "ARIA Role",
    category: "aria",
    valueType: "string",
    placeholder: "e.g. button, status, tab",
  },
  {
    key: "aria-label",
    label: "ARIA Label",
    category: "aria",
    valueType: "string",
    placeholder: "Accessible screen-reader label",
  },
  {
    key: "aria-describedby",
    label: "ARIA Described By",
    category: "aria",
    valueType: "string",
    placeholder: "ID of describing element",
  },
  {
    key: "aria-disabled",
    label: "ARIA Disabled",
    category: "aria",
    valueType: "boolean",
    defaultValue: "true",
  },
  {
    key: "aria-expanded",
    label: "ARIA Expanded",
    category: "aria",
    valueType: "boolean",
    defaultValue: "false",
  },
  {
    key: "aria-pressed",
    label: "ARIA Pressed",
    category: "aria",
    valueType: "boolean",
    defaultValue: "false",
  },
  {
    key: "aria-busy",
    label: "ARIA Busy",
    category: "aria",
    valueType: "boolean",
    defaultValue: "false",
  },
  {
    key: "aria-hidden",
    label: "ARIA Hidden",
    category: "aria",
    valueType: "boolean",
    defaultValue: "true",
  },
];

const DATA_ATTR_PRESETS: PropCatalogEntry[] = [
  {
    key: "data-testid",
    label: "Test ID",
    category: "data",
    valueType: "string",
    placeholder: "e.g. submit-button",
  },
  {
    key: "data-slot",
    label: "Data Slot",
    category: "data",
    valueType: "string",
    placeholder: "e.g. primary-cta",
  },
  {
    key: "data-state",
    label: "Data State",
    category: "data",
    valueType: "string",
    placeholder: "e.g. active, open, idle",
  },
  {
    key: "data-action",
    label: "Data Action",
    category: "data",
    valueType: "string",
    placeholder: "Analytics or tracking action key",
  },
  {
    key: "data-analytics",
    label: "Data Analytics",
    category: "data",
    valueType: "string",
    placeholder: "Analytics event tag",
  },
];

const COMPONENT_SPECIFIC_PROPS: Record<string, PropCatalogEntry[]> = {
  button: [
    {
      key: "variant",
      label: "Button Variant",
      category: "component",
      valueType: "enum",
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
    {
      key: "disabled",
      label: "Disabled",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
      description: "Disable clicks statically, from state (e.g. isLoading), or expression.",
    },
    {
      key: "loading",
      label: "Loading Spinner",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
      description: "Show loading spinner inside the button when true.",
    },
    {
      key: "type",
      label: "HTML Button Type",
      category: "component",
      valueType: "enum",
      defaultValue: "button",
      enumOptions: [
        { value: "button", label: "button" },
        { value: "submit", label: "submit" },
        { value: "reset", label: "reset" },
      ],
    },
    {
      key: "icon",
      label: "Lucide Icon",
      category: "component",
      valueType: "string",
      placeholder: "e.g. Sparkles, Send, Plus, Trash2",
    },
    {
      key: "iconPosition",
      label: "Icon Position",
      category: "component",
      valueType: "enum",
      defaultValue: "left",
      enumOptions: [
        { value: "left", label: "Left" },
        { value: "right", label: "Right" },
      ],
    },
    {
      key: "autoFocus",
      label: "Auto Focus",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
    {
      key: "name",
      label: "Form Field Name",
      category: "component",
      valueType: "string",
      placeholder: "e.g. submitAction",
    },
    {
      key: "form",
      label: "Form ID",
      category: "component",
      valueType: "string",
      placeholder: "Associated form element ID",
    },
    {
      key: "asChild",
      label: "As Child",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
  ],
  input: [
    {
      key: "name",
      label: "Input Name",
      category: "component",
      valueType: "string",
      placeholder: "e.g. email",
    },
    {
      key: "autoComplete",
      label: "Autocomplete",
      category: "component",
      valueType: "string",
      placeholder: "e.g. email, off, current-password",
    },
    {
      key: "autoFocus",
      label: "Auto Focus",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
    {
      key: "required",
      label: "Required",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
    {
      key: "maxLength",
      label: "Max Length",
      category: "component",
      valueType: "number",
      defaultValue: "120",
    },
    {
      key: "minLength",
      label: "Min Length",
      category: "component",
      valueType: "number",
      defaultValue: "1",
    },
    {
      key: "pattern",
      label: "Regex Pattern",
      category: "component",
      valueType: "string",
      placeholder: "HTML validation pattern",
    },
  ],
  badge: [
    {
      key: "variant",
      label: "Badge Variant",
      category: "component",
      valueType: "enum",
      defaultValue: "secondary",
      enumOptions: [
        { value: "default", label: "Default" },
        { value: "secondary", label: "Secondary" },
        { value: "outline", label: "Outline" },
        { value: "destructive", label: "Destructive" },
      ],
    },
  ],
  switch: [
    {
      key: "name",
      label: "Field Name",
      category: "component",
      valueType: "string",
      placeholder: "e.g. notificationsEnabled",
    },
    {
      key: "required",
      label: "Required",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
  ],
  checkbox: [
    {
      key: "name",
      label: "Field Name",
      category: "component",
      valueType: "string",
      placeholder: "e.g. acceptTerms",
    },
    {
      key: "required",
      label: "Required",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
  ],
  alert: [
    {
      key: "variant",
      label: "Alert Variant",
      category: "component",
      valueType: "enum",
      defaultValue: "default",
      enumOptions: [
        { value: "default", label: "Default" },
        { value: "destructive", label: "Destructive" },
      ],
    },
  ],
  textarea: [
    {
      key: "name",
      label: "Textarea Name",
      category: "component",
      valueType: "string",
      placeholder: "e.g. description",
    },
    {
      key: "rows",
      label: "Rows",
      category: "component",
      valueType: "number",
      defaultValue: "4",
    },
    {
      key: "required",
      label: "Required",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
    {
      key: "maxLength",
      label: "Max Length",
      category: "component",
      valueType: "number",
      defaultValue: "500",
    },
    {
      key: "disabled",
      label: "Disabled",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
  ],
  select: [
    {
      key: "name",
      label: "Field Name",
      category: "component",
      valueType: "string",
      placeholder: "e.g. country",
    },
    {
      key: "required",
      label: "Required",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
    {
      key: "disabled",
      label: "Disabled",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
  ],
  toggle: [
    {
      key: "variant",
      label: "Toggle Variant",
      category: "component",
      valueType: "enum",
      defaultValue: "outline",
      enumOptions: [
        { value: "default", label: "Default" },
        { value: "outline", label: "Outline" },
      ],
    },
    {
      key: "disabled",
      label: "Disabled",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
  ],
  card: [
    {
      key: "cardSize",
      label: "Card Size",
      category: "component",
      valueType: "enum",
      defaultValue: "default",
      enumOptions: [
        { value: "default", label: "Default" },
        { value: "sm", label: "Small (sm)" },
      ],
    },
  ],
  progress: [
    {
      key: "max",
      label: "Max Value",
      category: "component",
      valueType: "number",
      defaultValue: "100",
    },
  ],
  link: [
    {
      key: "href",
      label: "Destination URL",
      category: "component",
      valueType: "string",
      placeholder: "/dashboard",
    },
    {
      key: "target",
      label: "Link Target",
      category: "component",
      valueType: "enum",
      defaultValue: "_blank",
      enumOptions: [
        { value: "_self", label: "Same Tab (_self)" },
        { value: "_blank", label: "New Tab (_blank)" },
      ],
    },
    {
      key: "rel",
      label: "Relationship (rel)",
      category: "component",
      valueType: "string",
      placeholder: "noopener noreferrer",
    },
  ],
  image: [
    {
      key: "src",
      label: "Image Source",
      category: "component",
      valueType: "string",
      placeholder: "/images/hero.png",
    },
    {
      key: "alt",
      label: "Alt Text",
      category: "component",
      valueType: "string",
      placeholder: "Descriptive alt text",
    },
    {
      key: "loading",
      label: "Loading Strategy",
      category: "component",
      valueType: "enum",
      defaultValue: "lazy",
      enumOptions: [
        { value: "lazy", label: "lazy" },
        { value: "eager", label: "eager" },
      ],
    },
    {
      key: "width",
      label: "Width",
      category: "component",
      valueType: "number",
      defaultValue: "400",
    },
    {
      key: "height",
      label: "Height",
      category: "component",
      valueType: "number",
      defaultValue: "300",
    },
  ],
  avatar: [
    {
      key: "src",
      label: "Avatar Image URL",
      category: "component",
      valueType: "string",
      placeholder: "https://...",
    },
    {
      key: "alt",
      label: "Alt Text",
      category: "component",
      valueType: "string",
      placeholder: "User avatar",
    },
  ],
  slider: [
    {
      key: "min",
      label: "Min",
      category: "component",
      valueType: "number",
      defaultValue: "0",
    },
    {
      key: "max",
      label: "Max",
      category: "component",
      valueType: "number",
      defaultValue: "100",
    },
    {
      key: "step",
      label: "Step",
      category: "component",
      valueType: "number",
      defaultValue: "1",
    },
    {
      key: "orientation",
      label: "Orientation",
      category: "component",
      valueType: "enum",
      defaultValue: "horizontal",
      enumOptions: [
        { value: "horizontal", label: "Horizontal" },
        { value: "vertical", label: "Vertical" },
      ],
    },
    {
      key: "disabled",
      label: "Disabled",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
  ],
  "radio-group": [
    {
      key: "name",
      label: "Field Name",
      category: "component",
      valueType: "string",
      placeholder: "e.g. plan",
    },
    {
      key: "orientation",
      label: "Orientation",
      category: "component",
      valueType: "enum",
      defaultValue: "vertical",
      enumOptions: [
        { value: "vertical", label: "Vertical" },
        { value: "horizontal", label: "Horizontal" },
      ],
    },
    {
      key: "required",
      label: "Required",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
    {
      key: "disabled",
      label: "Disabled",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
  ],
  tabs: [
    {
      key: "orientation",
      label: "Orientation",
      category: "component",
      valueType: "enum",
      defaultValue: "horizontal",
      enumOptions: [
        { value: "horizontal", label: "Horizontal" },
        { value: "vertical", label: "Vertical" },
      ],
    },
    {
      key: "defaultValue",
      label: "Default Tab",
      category: "component",
      valueType: "string",
      placeholder: "tab-1",
    },
  ],
  accordion: [
    {
      key: "collapsible",
      label: "Collapsible",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
    {
      key: "defaultValue",
      label: "Default Open Item",
      category: "component",
      valueType: "string",
      placeholder: "item-1",
    },
  ],
  calendar: [
    {
      key: "showWeekNumber",
      label: "Show Week Numbers",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
    {
      key: "showOutsideDays",
      label: "Show Outside Days",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
    {
      key: "disabled",
      label: "Disabled",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
  ],
  "date-picker": [
    {
      key: "placeholder",
      label: "Placeholder",
      category: "component",
      valueType: "string",
      placeholder: "Pick a date",
    },
    {
      key: "disabled",
      label: "Disabled",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
  ],
  "input-otp": [
    {
      key: "maxLength",
      label: "Code Length",
      category: "component",
      valueType: "number",
      defaultValue: "6",
    },
    {
      key: "disabled",
      label: "Disabled",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
  ],
  separator: [
    {
      key: "orientation",
      label: "Orientation",
      category: "component",
      valueType: "enum",
      defaultValue: "horizontal",
      enumOptions: [
        { value: "horizontal", label: "Horizontal" },
        { value: "vertical", label: "Vertical" },
      ],
    },
    {
      key: "decorative",
      label: "Decorative",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
  ],
  "toggle-group": [
    {
      key: "variant",
      label: "Variant",
      category: "component",
      valueType: "enum",
      defaultValue: "outline",
      enumOptions: [
        { value: "default", label: "Default" },
        { value: "outline", label: "Outline" },
      ],
    },
    {
      key: "disabled",
      label: "Disabled",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
  ],
  dialog: [
    {
      key: "variant",
      label: "Trigger Variant",
      category: "component",
      valueType: "enum",
      defaultValue: "outline",
      enumOptions: [
        { value: "default", label: "Default" },
        { value: "outline", label: "Outline" },
        { value: "secondary", label: "Secondary" },
        { value: "destructive", label: "Destructive" },
        { value: "ghost", label: "Ghost" },
      ],
    },
    {
      key: "disabled",
      label: "Disabled",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
  ],
  sheet: [
    {
      key: "variant",
      label: "Trigger Variant",
      category: "component",
      valueType: "enum",
      defaultValue: "outline",
      enumOptions: [
        { value: "default", label: "Default" },
        { value: "outline", label: "Outline" },
        { value: "secondary", label: "Secondary" },
        { value: "ghost", label: "Ghost" },
      ],
    },
    {
      key: "disabled",
      label: "Disabled",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
  ],
  drawer: [
    {
      key: "variant",
      label: "Trigger Variant",
      category: "component",
      valueType: "enum",
      defaultValue: "outline",
      enumOptions: [
        { value: "default", label: "Default" },
        { value: "outline", label: "Outline" },
        { value: "secondary", label: "Secondary" },
        { value: "ghost", label: "Ghost" },
      ],
    },
    {
      key: "disabled",
      label: "Disabled",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
  ],
  popover: [
    {
      key: "variant",
      label: "Trigger Variant",
      category: "component",
      valueType: "enum",
      defaultValue: "outline",
      enumOptions: [
        { value: "default", label: "Default" },
        { value: "outline", label: "Outline" },
        { value: "secondary", label: "Secondary" },
        { value: "ghost", label: "Ghost" },
      ],
    },
    {
      key: "disabled",
      label: "Disabled",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
  ],
  tooltip: [
    {
      key: "variant",
      label: "Trigger Variant",
      category: "component",
      valueType: "enum",
      defaultValue: "ghost",
      enumOptions: [
        { value: "default", label: "Default" },
        { value: "outline", label: "Outline" },
        { value: "ghost", label: "Ghost" },
      ],
    },
    {
      key: "disabled",
      label: "Disabled",
      category: "component",
      valueType: "boolean",
      defaultValue: "true",
    },
  ],
};

export function getRelevantPropsForComponent(
  componentType: StateRenderComponent | string,
): PropCatalogEntry[] {
  const specific =
    COMPONENT_SPECIFIC_PROPS[componentType as StateRenderComponent] || [
      {
        key: "disabled",
        label: "Disabled",
        category: "component" as const,
        valueType: "boolean" as const,
        defaultValue: "true",
      },
    ];

  return [
    ...specific,
    ...STYLE_PROPS,
    ...DATA_ATTR_PRESETS,
    ...ARIA_AND_DOM_PROPS,
  ];
}

export function getPropCatalogEntry(
  componentType: StateRenderComponent | string,
  propKey: string,
): PropCatalogEntry | undefined {
  return getRelevantPropsForComponent(componentType).find((p) => p.key === propKey);
}

export function isValidPropName(name: string): boolean {
  const trimmed = name.trim();
  return /^[A-Za-z_:$][A-Za-z0-9_.:-]*$/.test(trimmed);
}

export function inferCustomPropCategory(propKey: string): PropCatalogCategory {
  if (propKey.startsWith("data-")) return "data";
  if (propKey.startsWith("aria-")) return "aria";
  if (propKey === "className" || propKey === "style") return "style";
  return "dom";
}
