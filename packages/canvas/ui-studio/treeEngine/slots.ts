import type { ComponentBindingType } from "../../types/simulation";
import type {
  StudioComponentNode,
  StudioFrameDisplay,
  StudioFrameLayout,
  StudioFrameNode,
  StudioNode,
} from "../../types/studio";
import { getLegoComponentSpec } from "../registry";
import { createStudioSlotFrame } from "./treeOps";

export function buildDefaultSidebarHeaderRow(
  idPrefix: string,
  title: string,
  subtitle: string,
): StudioFrameNode {
  const textChildren: StudioComponentNode[] = [
    {
      id: `${idPrefix}-hdr-title`,
      nodeType: "component",
      name: "Brand Title",
      label: title,
      componentType: "text",
      variant: "default",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      style: { fontSize: "sm", fontWeight: "semibold" },
      interactionKind: "flow",
      stackTier: "flow",
      bindings: {
        text: { kind: "static", value: title },
      },
    },
  ];
  if (subtitle) {
    textChildren.push({
      id: `${idPrefix}-hdr-subtitle`,
      nodeType: "component",
      name: "Brand Subtitle",
      label: subtitle,
      componentType: "text",
      variant: "muted",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      style: { fontSize: "xs" },
      interactionKind: "flow",
      stackTier: "flow",
      bindings: {
        text: { kind: "static", value: subtitle },
      },
    });
  }

  const textStack = createStudioSlotFrame(`${idPrefix}-hdr-text`, "Brand Text", {
    display: "stack-v",
    gap: 0,
    padding: { top: 0, right: 0, bottom: 0, left: 0 },
    children: textChildren,
  });

  const headerRow = createStudioSlotFrame(`${idPrefix}-hdr-row`, "Header Row", {
    display: "stack-h",
    gap: 6,
    padding: { top: 2, right: 4, bottom: 2, left: 4 },
    children: [
      textStack,
      {
        id: `${idPrefix}-hdr-trigger`,
        nodeType: "component",
        name: "Sidebar Trigger",
        label: "Toggle Sidebar",
        componentType: "sidebar-trigger",
        variant: "ghost",
        layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
        interactionKind: "flow",
        stackTier: "flow",
      },
    ],
  });
  headerRow.frameLayout.alignItems = "center";
  headerRow.frameLayout.justifyContent = "between";
  return headerRow;
}

export function createDefaultSidebarSlots(
  nodeId: string,
  existingSlots?: Record<string, StudioFrameNode>,
): Record<string, StudioFrameNode> {
  return {
    ...(existingSlots || {}),
    header:
      existingSlots?.header ||
      createStudioSlotFrame(`${nodeId}-slot-header`, "Sidebar Header", {
        gap: 6,
      }),
    content:
      existingSlots?.content ||
      createStudioSlotFrame(`${nodeId}-slot-content`, "Sidebar Content", {
        gap: 8,
      }),
    footer:
      existingSlots?.footer ||
      createStudioSlotFrame(`${nodeId}-slot-footer`, "Sidebar Footer", {
        gap: 6,
      }),
  };
}

export function ensureSidebarSlots(node: StudioComponentNode): StudioComponentNode {
  if (node.componentType !== "sidebar") return node;
  const hasAllSlots = Boolean(
    node.slots?.header && node.slots?.content && node.slots?.footer,
  );
  const resolvedSlots = hasAllSlots
    ? node.slots!
    : createDefaultSidebarSlots(node.id, node.slots);

  const needsHeaderNodes =
    node.propMappings?.sidebarShowBrandHeader === undefined &&
    resolvedSlots.header!.children.length === 0;

  if (hasAllSlots && !needsHeaderNodes) {
    return node;
  }

  const nextHeaderSlot = needsHeaderNodes
    ? {
      ...resolvedSlots.header!,
      children: [
        buildDefaultSidebarHeaderRow(
          node.id,
          node.propMappings?.sidebarTitle || node.label || "Workspace",
          node.propMappings?.sidebarSubtitle || "App Router",
        ),
      ],
    }
    : resolvedSlots.header!;

  return {
    ...node,
    ...(needsHeaderNodes
      ? {
        propMappings: {
          ...(node.propMappings || {}),
          sidebarShowBrandHeader: false,
        },
      }
      : {}),
    slots: {
      ...resolvedSlots,
      header: nextHeaderSlot,
    },
  };
}

export function ensureSidebarGroupSlots(
  node: StudioComponentNode,
): StudioComponentNode {
  if (node.componentType !== "sidebar-group") return node;
  if (node.slots?.header) return node;
  const groupLabel =
    node.propMappings?.sidebarGroupLabel ||
    node.label ||
    node.name ||
    "Group";
  const headerTextNode: StudioComponentNode = {
    id: `${node.id}-hdr-label`,
    nodeType: "component",
    name: "Group Header",
    label: groupLabel,
    componentType: "text",
    variant: "muted",
    layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
    style: { fontSize: "xs", fontWeight: "medium" },
    interactionKind: "flow",
    stackTier: "flow",
    bindings: {
      text: { kind: "static", value: groupLabel },
    },
  };
  return {
    ...node,
    slots: {
      ...(node.slots || {}),
      header: createStudioSlotFrame(`${node.id}-slot-header`, "Group Header", {
        display: "stack-h",
        gap: 4,
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
        children: [headerTextNode],
      }),
      ...(node.slots?.content
        ? {}
        : {
            content: createStudioSlotFrame(
              `${node.id}-slot-content`,
              "Group Content",
              {
                display: "stack-v",
                gap: 4,
                padding: { top: 2, right: 2, bottom: 2, left: 2 },
              },
            ),
          }),
    },
  };
}

function makeOverlayHeaderNode(
  id: string,
  titleLabel: string,
  descriptionLabel: string,
): StudioComponentNode {
  const hdrId = `${id}-hdr`;
  return {
    id: hdrId,
    nodeType: "component",
    name: "Overlay Header",
    label: "Overlay Header",
    componentType: "overlay-header",
    variant: "default",
    layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
    interactionKind: "flow",
    stackTier: "overlay",
    slots: {
      content: createStudioSlotFrame(`${hdrId}-slot-content`, "Header Elements", {
        display: "stack-v",
        gap: 4,
        children: [
          {
            id: `${hdrId}-title`,
            nodeType: "component",
            name: "Title",
            label: titleLabel,
            componentType: "overlay-title",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "overlay",
          },
          {
            id: `${hdrId}-desc`,
            nodeType: "component",
            name: "Description",
            label: descriptionLabel,
            componentType: "overlay-description",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "overlay",
          },
        ],
      }),
    },
  };
}

function makeOverlayTextNode(
  id: string,
  name: string,
  label: string,
  variant: string = "default",
): StudioComponentNode {
  return {
    id,
    nodeType: "component",
    name,
    label,
    componentType: "text",
    variant,
    layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
    interactionKind: "flow",
    stackTier: "flow",
  };
}

function makeOverlayButtonNode(
  id: string,
  label: string,
  variant: string = "default",
  align?: "left" | "center" | "right",
): StudioComponentNode {
  return {
    id,
    nodeType: "component",
    name: label,
    label,
    componentType: "button",
    variant,
    layout: {
      position: "relative",
      widthMode: align === "left" ? "fill" : "hug",
      heightMode: "hug",
    },
    ...(align ? { style: { textAlign: align } } : {}),
    interactionKind: "flow",
    stackTier: "flow",
  };
}

function makeOverlayBodyFrame(id: string, name: string): StudioFrameNode {
  return {
    id: `${id}-body`,
    nodeType: "frame",
    name,
    label: name,
    layout: {
      position: "relative",
      widthMode: "fill",
      heightMode: "hug",
      overflow: "visible",
    },
    frameLayout: {
      display: "stack-v",
      gap: 8,
      wrap: false,
      padding: { top: 4, right: 4, bottom: 4, left: 4 },
      alignItems: "stretch",
      justifyContent: "start",
    },
    children: [],
  };
}

function makeOverlayRowFrame(
  id: string,
  name: string,
  children: StudioNode[],
  options?: {
    display?: StudioFrameDisplay;
    gap?: number;
    alignItems?: StudioFrameLayout["alignItems"];
    justifyContent?: StudioFrameLayout["justifyContent"];
  },
): StudioFrameNode {
  return {
    id,
    nodeType: "frame",
    name,
    label: name,
    layout: {
      position: "relative",
      widthMode: "fill",
      heightMode: "hug",
      overflow: "visible",
    },
    frameLayout: {
      display: options?.display ?? "stack-h",
      gap: options?.gap ?? 8,
      wrap: false,
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
      alignItems: options?.alignItems ?? "center",
      justifyContent: options?.justifyContent ?? "end",
    },
    children,
  };
}

export function createDefaultOverlayChildren(
  id: string,
  componentType: ComponentBindingType,
  title?: string,
  description?: string,
): StudioNode[] {
  switch (componentType) {
    case "popover": {
      const hdrId = `${id}-hdr`;
      return [
        {
          id: hdrId,
          nodeType: "component",
          name: "Popover Header",
          label: "Popover Header",
          componentType: "popover-header",
          variant: "default",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          interactionKind: "flow",
          stackTier: "overlay",
          slots: {
            content: createStudioSlotFrame(`${hdrId}-slot-content`, "Popover Header", {
              display: "stack-v",
              gap: 4,
              children: [
                {
                  id: `${hdrId}-title`,
                  nodeType: "component",
                  name: "Title",
                  label: title || "Title",
                  componentType: "popover-title",
                  variant: "default",
                  layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                  interactionKind: "flow",
                  stackTier: "overlay",
                },
                {
                  id: `${hdrId}-desc`,
                  nodeType: "component",
                  name: "Description text here.",
                  label: description || "Description text here.",
                  componentType: "popover-description",
                  variant: "default",
                  layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                  interactionKind: "flow",
                  stackTier: "overlay",
                },
              ],
            }),
          },
        },
        makeOverlayBodyFrame(id, "Popover Body"),
      ];
    }
    case "dialog":
      return [
        makeOverlayHeaderNode(
          id,
          title || "Dialog Title",
          description && description !== "Configure this overlay in the Studio sub-artboard."
            ? description
            : "Make changes here. Click save when you're done.",
        ),
        makeOverlayBodyFrame(id, "Dialog Body"),
        makeOverlayRowFrame(`${id}-footer`, "Dialog Footer", [
          makeOverlayButtonNode(`${id}-cancel`, "Cancel", "outline"),
          makeOverlayButtonNode(`${id}-save`, "Save changes", "default"),
        ]),
      ];
    case "alert-dialog":
      return [
        makeOverlayHeaderNode(
          id,
          title || "Are you absolutely sure?",
          description && description !== "Configure this overlay in the Studio sub-artboard."
            ? description
            : "This action cannot be undone. This will permanently delete your account and remove your data from our servers.",
        ),
        makeOverlayBodyFrame(id, "Alert Body"),
        makeOverlayRowFrame(`${id}-footer`, "Alert Footer", [
          makeOverlayButtonNode(`${id}-cancel`, "Cancel", "outline"),
          makeOverlayButtonNode(`${id}-continue`, "Continue", "default"),
        ]),
      ];
    case "sheet":
      return [
        makeOverlayHeaderNode(
          id,
          title || "Sheet Title",
          description && description !== "Configure this overlay in the Studio sub-artboard."
            ? description
            : "Configure your sheet content and actions here.",
        ),
        {
          id: `${id}-sep`,
          nodeType: "component",
          name: "Separator",
          label: "Separator",
          componentType: "separator",
          variant: "default",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          interactionKind: "flow",
          stackTier: "flow",
        },
        makeOverlayBodyFrame(id, "Sheet Body"),
      ];
    case "drawer":
      return [
        makeOverlayHeaderNode(
          id,
          title || "Drawer Title",
          description && description !== "Configure this overlay in the Studio sub-artboard."
            ? description
            : "Set your daily activity goal or add quick actions.",
        ),
        makeOverlayBodyFrame(id, "Drawer Body"),
        makeOverlayRowFrame(`${id}-footer`, "Drawer Footer", [
          makeOverlayButtonNode(`${id}-cancel`, "Cancel", "outline"),
          makeOverlayButtonNode(`${id}-submit`, "Submit", "default"),
        ]),
      ];
    case "hover-card":
      return [
        makeOverlayRowFrame(
          `${id}-row`,
          "Hover Card Row",
          [
            {
              id: `${id}-avatar`,
              nodeType: "component",
              name: "Avatar",
              label: "NJ",
              componentType: "avatar",
              variant: "default",
              layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
            },
            makeOverlayRowFrame(
              `${id}-meta`,
              "Hover Card Details",
              [
                makeOverlayTextNode(`${id}-title`, "Handle", title || "@nextjs", "h4"),
                makeOverlayTextNode(
                  `${id}-desc`,
                  "Bio",
                  description && description !== "Configure this overlay in the Studio sub-artboard."
                    ? description
                    : "The React Framework – created and maintained by @vercel.",
                  "muted",
                ),
              ],
              { display: "stack-v", gap: 2, alignItems: "stretch", justifyContent: "start" },
            ),
          ],
          { display: "stack-h", gap: 4, alignItems: "center", justifyContent: "start" },
        ),
      ];
    case "dropdown-menu":
      return [
        makeOverlayTextNode(`${id}-label`, "Menu Label", title || "My Account", "label"),
        makeOverlayButtonNode(`${id}-item-1`, "Profile", "ghost", "left"),
        makeOverlayButtonNode(`${id}-item-2`, "Billing", "ghost", "left"),
        makeOverlayButtonNode(`${id}-item-3`, "Settings", "ghost", "left"),
        {
          id: `${id}-sep-1`,
          nodeType: "component",
          name: "Separator",
          label: "Separator",
          componentType: "separator",
          variant: "default",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          interactionKind: "flow",
          stackTier: "flow",
        },
        makeOverlayButtonNode(`${id}-item-4`, "GitHub", "ghost", "left"),
        makeOverlayButtonNode(`${id}-item-5`, "Support", "ghost", "left"),
        {
          ...makeOverlayButtonNode(`${id}-item-6`, "API", "ghost", "left"),
          propMappings: { disabled: true },
        },
      ];
    default:
      return [];
  }
}

/**
 * Seeds editable default Header & Body children into legacy/empty overlay nodes once.
 * Uses persisted `propMappings._overlayDefaultsSeeded` (not an in-memory Set) so
 * unpersisted reads remain idempotent while user-deleted children stay deleted.
 */
export function ensureOverlaySlots(node: StudioComponentNode): StudioComponentNode {
  const spec = getLegoComponentSpec(node.componentType);
  // Fall back to the registry's defaultInteractionKind for saved nodes missing interactionKind.
  const isOverlayNode =
    node.interactionKind === "overlay" || spec?.defaultInteractionKind === "overlay";
  if (!isOverlayNode) return node;
  const existingOverlay = node.slots?.overlay;
  const hasChildren = Boolean(existingOverlay && existingOverlay.children.length > 0);
  const alreadySeeded = Boolean(node.propMappings?._overlayDefaultsSeeded);
  if (hasChildren || (existingOverlay && alreadySeeded)) {
    return node;
  }

  const isPopover = node.componentType === "popover";
  const isDropdownMenu = node.componentType === "dropdown-menu";
  const isAlertDialog = node.componentType === "alert-dialog";
  const defaultTitle =
    node.overlayConfig?.title ||
    (isPopover
      ? "Title"
      : isDropdownMenu
        ? "My Account"
        : isAlertDialog
          ? "Are you absolutely sure?"
          : node.label || node.name || node.componentType);
  const defaultDescription =
    node.overlayConfig?.description ||
    (isPopover
      ? "Description text here."
      : isAlertDialog
        ? "This action cannot be undone. This will permanently delete your account and remove your data from our servers."
        : undefined);

  const seededChildren = createDefaultOverlayChildren(
    node.id,
    node.componentType,
    defaultTitle,
    defaultDescription,
  );
  if (seededChildren.length === 0) return node;

  const nextOverlaySlot = existingOverlay
    ? { ...existingOverlay, children: seededChildren }
    : createStudioSlotFrame(
      `${node.id}-slot-overlay`,
      `${node.name || node.componentType} Overlay Body`,
      {
        gap: isDropdownMenu ? 0 : isAlertDialog ? 12 : isPopover ? 8 : 4,
        padding: isPopover || isDropdownMenu || isAlertDialog ? undefined : { top: 4, right: 4, bottom: 4, left: 4 },
        children: seededChildren,
      },
    );

  return {
    ...node,
    slots: {
      ...(node.slots || {}),
      overlay: nextOverlaySlot,
    },
  };
}

export function createDefaultChatSlots(
  id: string,
  options?: {
    chatTitle?: string;
    placeholder?: string;
    chatShowAvatars?: boolean;
    chatAutoScroll?: boolean;
  },
): Record<string, StudioFrameNode> {
  const chatTitle = options?.chatTitle || "Chat";
  const placeholder = options?.placeholder || "Ask anything...";
  const chatShowAvatars = options?.chatShowAvatars ?? true;
  const chatAutoScroll = options?.chatAutoScroll ?? true;

  const buildChatHeaderChildren = (prefix: string): StudioComponentNode[] => [
    {
      id: `${prefix}-icon`,
      nodeType: "component",
      name: "Bot Icon",
      label: "Bot",
      componentType: "icon",
      variant: "default",
      propMappings: { icon: "Bot" },
      layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
      interactionKind: "flow",
      stackTier: "flow",
    },
    {
      id: `${prefix}-title`,
      nodeType: "component",
      name: "Chat Title",
      label: chatTitle,
      componentType: "text",
      variant: "default",
      layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
      interactionKind: "flow",
      stackTier: "flow",
    },
  ];

  const buildChatMessageChildren = (
    prefix: string,
    role: "user" | "assistant",
    text: string,
  ): StudioComponentNode[] => [
    {
      id: `${prefix}-avatar`,
      nodeType: "component",
      name: role === "user" ? "User Avatar" : "Assistant Avatar",
      label: role === "user" ? "U" : "AI",
      componentType: "avatar",
      variant: "default",
      layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
      interactionKind: "flow",
      stackTier: "flow",
    },
    {
      id: `${prefix}-text`,
      nodeType: "component",
      name: "Message Text",
      label: text,
      componentType: "text",
      variant: "default",
      layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
      interactionKind: "flow",
      stackTier: "flow",
    },
  ];

  const buildChatInputChildren = (prefix: string): StudioComponentNode[] => [
    {
      id: `${prefix}-field`,
      nodeType: "component",
      name: "Prompt Input",
      label: placeholder,
      componentType: "input",
      variant: "default",
      propMappings: { placeholder },
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      interactionKind: "flow",
      stackTier: "flow",
    },
    {
      id: `${prefix}-send`,
      nodeType: "component",
      name: "Send Button",
      label: "Send",
      componentType: "button",
      variant: "default",
      propMappings: { icon: "Send" },
      layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
      interactionKind: "flow",
      stackTier: "flow",
    },
  ];

  return {
    content: createStudioSlotFrame(`${id}-slot-content`, "Chat Parts", {
      display: "stack-v",
      gap: 0,
      children: [
        {
          id: `${id}-header`,
          nodeType: "component",
          name: "Chat Header",
          label: chatTitle,
          componentType: "chat-header",
          variant: "default",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          interactionKind: "flow",
          stackTier: "flow",
          slots: {
            content: createStudioSlotFrame(`${id}-header-slot`, "Header Content", {
              display: "stack-h",
              gap: 8,
              children: buildChatHeaderChildren(`${id}-header`),
            }),
          },
        },
        {
          id: `${id}-scroller`,
          nodeType: "component",
          name: "Message Scroller",
          label: "Message Scroller",
          componentType: "message-scroller",
          variant: "default",
          propMappings: { chatAutoScroll },
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          interactionKind: "flow",
          stackTier: "flow",
          slots: {
            content: createStudioSlotFrame(`${id}-scroller-slot`, "Messages", {
              display: "stack-v",
              gap: 12,
              padding: { top: 16, right: 16, bottom: 16, left: 16 },
              children: [
                {
                  id: `${id}-msg-1`,
                  nodeType: "component",
                  name: "User Message",
                  label: "Add a dark mode toggle to the settings page.",
                  componentType: "chat-message",
                  variant: "user",
                  propMappings: { chatShowAvatars },
                  layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                  interactionKind: "flow",
                  stackTier: "flow",
                  slots: {
                    content: createStudioSlotFrame(`${id}-msg-1-slot`, "Message Content", {
                      display: "stack-h",
                      gap: 8,
                      children: buildChatMessageChildren(
                        `${id}-msg-1`,
                        "user",
                        "Add a dark mode toggle to the settings page.",
                      ),
                    }),
                  },
                },
                {
                  id: `${id}-msg-2`,
                  nodeType: "component",
                  name: "Assistant Message",
                  label: "next-themes is already set up, so I added a ModeToggle.",
                  componentType: "chat-message",
                  variant: "assistant",
                  propMappings: { chatShowAvatars },
                  layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                  interactionKind: "flow",
                  stackTier: "flow",
                  slots: {
                    content: createStudioSlotFrame(`${id}-msg-2-slot`, "Message Content", {
                      display: "stack-h",
                      gap: 8,
                      children: buildChatMessageChildren(
                        `${id}-msg-2`,
                        "assistant",
                        "next-themes is already set up, so I added a ModeToggle.",
                      ),
                    }),
                  },
                },
              ],
            }),
          },
        },
        {
          id: `${id}-input`,
          nodeType: "component",
          name: "Chat Prompt Input",
          label: placeholder,
          componentType: "chat-input",
          variant: "default",
          propMappings: { placeholder },
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          interactionKind: "flow",
          stackTier: "flow",
          slots: {
            content: createStudioSlotFrame(`${id}-input-slot`, "Input Content", {
              display: "stack-h",
              gap: 8,
              children: buildChatInputChildren(`${id}-input`),
            }),
          },
        },
      ],
    }),
  };
}

export function ensureChatSlots(node: StudioComponentNode): StudioComponentNode {
  if (node.componentType !== "chat") return node;
  if (node.slots?.content) return node;
  return {
    ...node,
    slots: {
      ...(node.slots || {}),
      ...createDefaultChatSlots(node.id, {
        chatTitle: node.propMappings?.chatTitle || node.label || node.name || "Chat",
        placeholder: node.propMappings?.placeholder || node.placeholder || "Ask anything...",
        chatShowAvatars: node.propMappings?.chatShowAvatars ?? true,
        chatAutoScroll: node.propMappings?.chatAutoScroll ?? true,
      }),
    },
  };
}

const DEFAULT_MODEL_OPTIONS = [
  { id: "gpt-5", label: "GPT-5", value: "gpt-5" },
  { id: "gpt-5-mini", label: "GPT-5 mini", value: "gpt-5-mini" },
  { id: "claude-sonnet-4-5", label: "Claude Sonnet 4.5", value: "claude-sonnet-4-5" },
  { id: "claude-haiku-4-5", label: "Claude Haiku 4.5", value: "claude-haiku-4-5" },
];

const DEFAULT_EFFORT_OPTIONS = [
  { id: "low", label: "Low", value: "low" },
  { id: "medium", label: "Medium", value: "medium" },
  { id: "high", label: "High", value: "high" },
];

export function createDefaultModelSelectorSlots(
  id: string,
  options?: {
    placeholder?: string;
    selectedModel?: string;
    reasoningEffort?: string;
  },
): Record<string, StudioFrameNode> {
  const placeholder = options?.placeholder || "Ask the agent to change your code...";
  const selectedModel = options?.selectedModel || "gpt-5";
  const reasoningEffort = options?.reasoningEffort || "medium";
  const modelLabel =
    DEFAULT_MODEL_OPTIONS.find((m) => m.value === selectedModel)?.label ||
    selectedModel ||
    "GPT-5";
  const effortLabel =
    DEFAULT_EFFORT_OPTIONS.find((e) => e.value === reasoningEffort)?.label ||
    reasoningEffort ||
    "Medium";

  const toolbarSlot = createStudioSlotFrame(`${id}-toolbar-slot`, "Toolbar Items", {
    display: "stack-h",
    gap: 6,
    children: [
      {
        id: `${id}-pickers`,
        nodeType: "frame",
        name: "Model Pickers",
        label: "Model Pickers",
        layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
        frameLayout: {
          display: "stack-h",
          gap: 6,
          alignItems: "center",
          justifyContent: "start",
        },
        children: [
          {
            id: `${id}-model`,
            nodeType: "component",
            name: "Model Picker",
            label: modelLabel,
            componentType: "dropdown-menu",
            variant: "ghost",
            overlayConfig: { triggerLabel: modelLabel },
            collectionConfig: {
              optionsMode: "static",
              options: DEFAULT_MODEL_OPTIONS,
            },
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
          {
            id: `${id}-effort`,
            nodeType: "component",
            name: "Reasoning Effort",
            label: effortLabel,
            componentType: "dropdown-menu",
            variant: "ghost",
            overlayConfig: { triggerLabel: effortLabel },
            collectionConfig: {
              optionsMode: "static",
              options: DEFAULT_EFFORT_OPTIONS,
            },
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
        ],
      },
      {
        id: `${id}-send`,
        nodeType: "component",
        name: "Send Prompt",
        label: "Send",
        componentType: "input-group-button",
        variant: "default",
        propMappings: { icon: "ArrowUp", inputGroupButtonSize: "icon-sm" },
        layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
        interactionKind: "flow",
        stackTier: "flow",
      },
    ],
  });
  toolbarSlot.frameLayout = {
    ...toolbarSlot.frameLayout,
    alignItems: "center",
    justifyContent: "between",
  };

  return {
    content: createStudioSlotFrame(`${id}-slot-content`, "Model Selector Parts", {
      display: "stack-v",
      gap: 0,
      children: [
        {
          id: `${id}-prompt`,
          nodeType: "component",
          name: "Prompt Textarea",
          label: placeholder,
          componentType: "input-group-textarea",
          variant: "default",
          propMappings: { placeholder },
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          interactionKind: "flow",
          stackTier: "flow",
        },
        {
          id: `${id}-toolbar`,
          nodeType: "component",
          name: "Model Selector Toolbar",
          label: "Toolbar",
          componentType: "input-group-addon",
          variant: "default",
          propMappings: { addonAlign: "block-end" },
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          interactionKind: "flow",
          stackTier: "flow",
          slots: {
            content: toolbarSlot,
          },
        },
      ],
    }),
  };
}

export function ensureModelSelectorSlots(
  node: StudioComponentNode,
): StudioComponentNode {
  if (node.componentType !== "model-selector") return node;
  if (!node.slots?.content) {
    return {
      ...node,
      slots: {
        ...(node.slots || {}),
        ...createDefaultModelSelectorSlots(node.id, {
          placeholder: node.propMappings?.placeholder || node.placeholder,
          selectedModel: node.propMappings?.selectedModel,
          reasoningEffort: node.propMappings?.reasoningEffort,
        }),
      },
    };
  }

  // Upgrade untouched legacy flat toolbars ([model, effort, send]) so pickers
  // stay grouped on the left and the send button is aligned to the right.
  const contentChildren = node.slots.content.children;
  const toolbarIdx = contentChildren.findIndex(
    (c): c is StudioComponentNode =>
      c.nodeType === "component" && c.id === `${node.id}-toolbar`,
  );
  if (toolbarIdx === -1) return node;
  const toolbar = contentChildren[toolbarIdx] as StudioComponentNode;
  const toolbarSlot = toolbar.slots?.content;
  if (!toolbarSlot || toolbarSlot.frameLayout.justifyContent === "between") {
    return node;
  }
  const [c0, c1, c2] = toolbarSlot.children;
  if (
    toolbarSlot.children.length !== 3 ||
    c0?.id !== `${node.id}-model` ||
    c1?.id !== `${node.id}-effort` ||
    c2?.id !== `${node.id}-send`
  ) {
    return node;
  }

  const pickersFrame: StudioFrameNode = {
    id: `${node.id}-pickers`,
    nodeType: "frame",
    name: "Model Pickers",
    label: "Model Pickers",
    layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
    frameLayout: {
      display: "stack-h",
      gap: 6,
      alignItems: "center",
      justifyContent: "start",
    },
    children: [c0, c1],
  };

  const nextToolbar: StudioComponentNode = {
    ...toolbar,
    slots: {
      ...toolbar.slots,
      content: {
        ...toolbarSlot,
        frameLayout: {
          ...toolbarSlot.frameLayout,
          alignItems: "center",
          justifyContent: "between",
        },
        children: [pickersFrame, c2],
      },
    },
  };

  const nextContentChildren = [...contentChildren];
  nextContentChildren[toolbarIdx] = nextToolbar;

  return {
    ...node,
    slots: {
      ...node.slots,
      content: {
        ...node.slots.content,
        children: nextContentChildren,
      },
    },
  };
}

export function createDefaultTableSlots(
  id: string,
  options?: {
    tableCaption?: string;
    tableFooterLabel?: string;
    tableFooterValue?: string;
  },
): Record<string, StudioFrameNode> {
  const captionText = options?.tableCaption || "A list of your recent invoices.";
  const footerLabel = options?.tableFooterLabel || "Total";
  const footerValue = options?.tableFooterValue || "$2,500.00";

  const makeHead = (suffix: string, text: string): StudioComponentNode => ({
    id: `${id}-head-${suffix}`,
    nodeType: "component",
    name: `${text} Head`,
    label: text,
    componentType: "table-head",
    variant: "default",
    layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
    interactionKind: "flow",
    stackTier: "flow",
    slots: {
      content: createStudioSlotFrame(`${id}-head-${suffix}-slot`, "Header Content", {
        display: "stack-h",
        gap: 4,
        children: [
          {
            id: `${id}-head-${suffix}-text`,
            nodeType: "component",
            name: "Header Text",
            label: text,
            componentType: "text",
            variant: "default",
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
        ],
      }),
    },
  });

  const makeCell = (
    suffix: string,
    cellName: string,
    child: StudioComponentNode,
  ): StudioComponentNode => ({
    id: `${id}-cell-${suffix}`,
    nodeType: "component",
    name: cellName,
    label: child.label,
    componentType: "table-cell",
    variant: "default",
    layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
    interactionKind: "flow",
    stackTier: "flow",
    slots: {
      content: createStudioSlotFrame(`${id}-cell-${suffix}-slot`, "Cell Content", {
        display: "stack-h",
        gap: 4,
        children: [child],
      }),
    },
  });

  return {
    content: createStudioSlotFrame(`${id}-slot-content`, "Table Parts", {
      display: "stack-v",
      gap: 0,
      children: [
        {
          id: `${id}-header`,
          nodeType: "component",
          name: "Table Header",
          label: "Table Header",
          componentType: "table-header",
          variant: "default",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          interactionKind: "flow",
          stackTier: "flow",
          slots: {
            content: createStudioSlotFrame(`${id}-header-slot`, "Header Rows", {
              display: "stack-v",
              gap: 0,
              children: [
                {
                  id: `${id}-header-row`,
                  nodeType: "component",
                  name: "Header Row",
                  label: "Header Row",
                  componentType: "table-row",
                  variant: "default",
                  layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                  interactionKind: "flow",
                  stackTier: "flow",
                  slots: {
                    content: createStudioSlotFrame(`${id}-header-row-slot`, "Cells", {
                      display: "stack-h",
                      gap: 0,
                      children: [
                        makeHead("name", "Name"),
                        makeHead("status", "Status"),
                        makeHead("updated", "Updated"),
                      ],
                    }),
                  },
                },
              ],
            }),
          },
        },
        {
          id: `${id}-body`,
          nodeType: "component",
          name: "Table Body",
          label: "Table Body",
          componentType: "table-body",
          variant: "default",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          interactionKind: "flow",
          stackTier: "flow",
          slots: {
            content: createStudioSlotFrame(`${id}-body-slot`, "Body Rows", {
              display: "stack-v",
              gap: 0,
              children: [
                {
                  id: `${id}-body-row`,
                  nodeType: "component",
                  name: "Body Row",
                  label: "Body Row",
                  componentType: "table-row",
                  variant: "default",
                  layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                  interactionKind: "flow",
                  stackTier: "flow",
                  slots: {
                    content: createStudioSlotFrame(`${id}-body-row-slot`, "Cells", {
                      display: "stack-h",
                      gap: 0,
                      children: [
                        makeCell("name", "Name Cell", {
                          id: `${id}-cell-name-text`,
                          nodeType: "component",
                          name: "Name Text",
                          label: "{name}",
                          componentType: "text",
                          variant: "muted",
                          layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
                          interactionKind: "flow",
                          stackTier: "flow",
                        }),
                        makeCell("status", "Status Cell", {
                          id: `${id}-cell-status-badge`,
                          nodeType: "component",
                          name: "Status Badge",
                          label: "{status}",
                          componentType: "badge",
                          variant: "secondary",
                          layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
                          interactionKind: "flow",
                          stackTier: "flow",
                        }),
                        makeCell("updated", "Updated Cell", {
                          id: `${id}-cell-updated-text`,
                          nodeType: "component",
                          name: "Updated Text",
                          label: "{updatedAt}",
                          componentType: "text",
                          variant: "muted",
                          layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
                          interactionKind: "flow",
                          stackTier: "flow",
                        }),
                      ],
                    }),
                  },
                },
              ],
            }),
          },
        },
        {
          id: `${id}-footer`,
          nodeType: "component",
          name: "Table Footer",
          label: "Table Footer",
          componentType: "table-footer",
          variant: "default",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          interactionKind: "flow",
          stackTier: "flow",
          slots: {
            content: createStudioSlotFrame(`${id}-footer-slot`, "Footer Rows", {
              display: "stack-v",
              gap: 0,
              children: [
                {
                  id: `${id}-footer-row`,
                  nodeType: "component",
                  name: "Footer Row",
                  label: "Footer Row",
                  componentType: "table-row",
                  variant: "default",
                  layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                  interactionKind: "flow",
                  stackTier: "flow",
                  slots: {
                    content: createStudioSlotFrame(`${id}-footer-row-slot`, "Cells", {
                      display: "stack-h",
                      gap: 0,
                      children: [
                        makeCell("footer-label", "Footer Label Cell", {
                          id: `${id}-footer-label-text`,
                          nodeType: "component",
                          name: "Footer Label",
                          label: footerLabel,
                          componentType: "text",
                          variant: "default",
                          layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
                          interactionKind: "flow",
                          stackTier: "flow",
                        }),
                        makeCell("footer-value", "Footer Value Cell", {
                          id: `${id}-footer-value-text`,
                          nodeType: "component",
                          name: "Footer Value",
                          label: footerValue,
                          componentType: "text",
                          variant: "default",
                          layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
                          interactionKind: "flow",
                          stackTier: "flow",
                        }),
                      ],
                    }),
                  },
                },
              ],
            }),
          },
        },
        {
          id: `${id}-caption`,
          nodeType: "component",
          name: "Table Caption",
          label: captionText,
          componentType: "table-caption",
          variant: "default",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          interactionKind: "flow",
          stackTier: "flow",
          slots: {
            content: createStudioSlotFrame(`${id}-caption-slot`, "Caption Content", {
              display: "stack-h",
              gap: 4,
              children: [
                {
                  id: `${id}-caption-text`,
                  nodeType: "component",
                  name: "Caption Text",
                  label: captionText,
                  componentType: "text",
                  variant: "muted",
                  layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
                  interactionKind: "flow",
                  stackTier: "flow",
                },
              ],
            }),
          },
        },
      ],
    }),
  };
}

export function ensureTableSlots(node: StudioComponentNode): StudioComponentNode {
  if (node.componentType !== "table") return node;
  if (node.slots?.content) return node;
  return {
    ...node,
    slots: {
      ...(node.slots || {}),
      ...createDefaultTableSlots(node.id, {
        tableCaption: node.propMappings?.tableCaption,
        tableFooterLabel: node.propMappings?.tableFooterLabel,
        tableFooterValue: node.propMappings?.tableFooterValue,
      }),
    },
  };
}

export function createDefaultReasoningSlots(
  id: string,
  options?: {
    streaming?: boolean;
    duration?: string;
    defaultOpen?: boolean;
    text?: string;
  },
): Record<string, StudioFrameNode> {
  const streaming = options?.streaming ?? false;
  const duration = options?.duration ?? "4s";
  const defaultOpen = options?.defaultOpen ?? true;
  const thinkingText =
    options?.text ||
    "Checking the existing layout and theme setup before adding the toggle control.";

  return {
    content: createStudioSlotFrame(`${id}-slot-content`, "Reasoning Parts", {
      display: "stack-v",
      gap: 4,
      children: [
        {
          id: `${id}-collapsible`,
          nodeType: "component",
          name: "Trace Collapsible",
          label: "Trace Collapsible",
          componentType: "trace-collapsible",
          variant: "default",
          propMappings: { reasoningDefaultOpen: defaultOpen },
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          interactionKind: "flow",
          stackTier: "flow",
          slots: {
            content: createStudioSlotFrame(
              `${id}-collapsible-slot`,
              "Collapsible Parts",
              {
                display: "stack-v",
                gap: 4,
                children: [
                  {
                    id: `${id}-line`,
                    nodeType: "component",
                    name: "Trace Line",
                    label: streaming ? "Thinking" : "Thought",
                    componentType: "trace-line",
                    variant: "default",
                    propMappings: { traceStatus: streaming ? "running" : "done" },
                    layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                    interactionKind: "flow",
                    stackTier: "flow",
                    slots: {
                      content: createStudioSlotFrame(`${id}-line-slot`, "Line Parts", {
                        display: "stack-h",
                        gap: 6,
                        children: [
                          {
                            id: `${id}-icon`,
                            nodeType: "component",
                            name: "Trace Icon",
                            label: streaming ? "LoaderCircle" : "CircleCheck",
                            componentType: "trace-icon",
                            variant: "default",
                            propMappings: {
                              icon: streaming ? "LoaderCircle" : "CircleCheck",
                            },
                            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
                            interactionKind: "flow",
                            stackTier: "flow",
                          },
                          {
                            id: `${id}-title`,
                            nodeType: "component",
                            name: "Trace Title",
                            label: streaming ? "Thinking" : "Thought",
                            componentType: "trace-title",
                            variant: "default",
                            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
                            interactionKind: "flow",
                            stackTier: "flow",
                          },
                          {
                            id: `${id}-description`,
                            nodeType: "component",
                            name: "Trace Description",
                            label: duration,
                            componentType: "trace-description",
                            variant: "default",
                            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
                            interactionKind: "flow",
                            stackTier: "flow",
                          },
                        ],
                      }),
                    },
                  },
                  {
                    id: `${id}-content`,
                    nodeType: "component",
                    name: "Trace Content",
                    label: thinkingText,
                    componentType: "trace-content",
                    variant: "default",
                    layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                    interactionKind: "flow",
                    stackTier: "flow",
                  },
                ],
              },
            ),
          },
        },
      ],
    }),
  };
}

export function ensureReasoningSlots(
  node: StudioComponentNode,
): StudioComponentNode {
  if (node.componentType !== "reasoning") return node;
  if (node.slots?.content) return node;
  return {
    ...node,
    slots: {
      ...(node.slots || {}),
      ...createDefaultReasoningSlots(node.id, {
        streaming: node.propMappings?.reasoningStreaming,
        duration: node.propMappings?.reasoningDuration,
        defaultOpen: node.propMappings?.reasoningDefaultOpen,
      }),
    },
  };
}
