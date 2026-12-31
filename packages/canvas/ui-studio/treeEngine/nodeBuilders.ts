import type { ComponentBindingType } from "../../types/simulation";
import type {
  StudioComponentNode,
  StudioFrameDisplay,
  StudioFrameNode,
  StudioNode,
} from "../../types/studio";
import { getLegoComponentSpec } from "../registry";
import {
  getDefaultBoxForComponentType,
  isSidebarStudioNode,
  sanitizeSidebarStudioNode,
  supportsFrameLayout,
} from "./layout";
import {
  buildDefaultSidebarHeaderRow,
  createDefaultChatSlots,
  createDefaultModelSelectorSlots,
  createDefaultOverlayChildren,
  createDefaultReasoningSlots,
  createDefaultSidebarSlots,
  createDefaultTableSlots,
} from "./slots";
import { createStudioSlotFrame } from "./treeOps";

function createSlotTextNode(params: {
  id: string;
  name: string;
  text: string;
  variant?: "default" | "muted";
  fontSize?: "xs" | "sm" | "base";
  fontWeight?: "normal" | "medium" | "semibold";
}): StudioComponentNode {
  return {
    id: params.id,
    nodeType: "component",
    name: params.name,
    label: params.text,
    componentType: "text",
    variant: params.variant ?? "default",
    layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
    style: {
      fontSize: params.fontSize ?? "sm",
      ...(params.fontWeight ? { fontWeight: params.fontWeight } : {}),
    },
    interactionKind: "flow",
    stackTier: "flow",
    bindings: {
      text: { kind: "static", value: params.text },
    },
  };
}

function createSidebarGroupSlots(
  groupId: string,
  groupLabel: string,
  contentChildren: StudioNode[] = [],
) {
  const headerTextNode = createSlotTextNode({
    id: `${groupId}-hdr-label`,
    name: "Group Header",
    text: groupLabel,
    variant: "muted",
    fontSize: "xs",
    fontWeight: "medium",
  });
  return {
    header: createStudioSlotFrame(`${groupId}-slot-header`, "Group Header", {
      display: "stack-h",
      gap: 4,
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
      children: [headerTextNode],
    }),
    content: createStudioSlotFrame(`${groupId}-slot-content`, "Group Content", {
      display: "stack-v",
      gap: 4,
      padding: { top: 2, right: 2, bottom: 2, left: 2 },
      children: contentChildren,
    }),
  };
}

export function buildDefaultStudioNode(params: {
  id: string;
  name: string;
  componentType: ComponentBindingType;
  customComponentId?: string;
}): StudioNode {
  const { id, name, componentType, customComponentId } = params;

  if (componentType === "children-slot") {
    return {
      id,
      nodeType: "children-slot",
      name: "{children}",
      label: "Page Content ({children})",
      layout: {
        position: "relative",
        widthMode: "fill",
        heightMode: "fill",
        minHeight: "320px",
        overflow: "visible",
      },
    };
  }

  if (
    componentType === "frame" ||
    componentType === "stack-v" ||
    componentType === "stack-h" ||
    componentType === "container" ||
    componentType === "div"
  ) {
    const display: StudioFrameDisplay =
      componentType === "stack-h" ? "stack-h" : "stack-v";
    const isDiv = componentType === "div";
    return {
      id,
      nodeType: "frame",
      name,
      label: name,
      ...(isDiv ? { htmlTag: "div" as const } : {}),
      layout: {
        position: "relative",
        widthMode: "fill",
        heightMode: "hug",
        minHeight: "80px",
        overflow: "visible",
      },
      frameLayout: {
        display,
        gap: 4,
        wrap: false,
        padding: isDiv
          ? { top: 0, right: 0, bottom: 0, left: 0 }
          : { top: 4, right: 4, bottom: 4, left: 4 },
        alignItems: display === "stack-h" ? "center" : "stretch",
        justifyContent: "start",
      },
      children: [],
    };
  }

  const spec = getLegoComponentSpec(componentType);
  const comp: StudioComponentNode = {
    id,
    nodeType: "component",
    name,
    label: name,
    componentType,
    variant: spec.supportedVariants[0] || "default",
    layout: getDefaultBoxForComponentType(componentType),
    interactionKind: spec.defaultInteractionKind,
    stackTier: spec.defaultStackTier,
    customComponentId,
  };

  if (componentType === "sidebar") {
    comp.variant = "sidebar";
    comp.propMappings = {
      sidebarTitle: name === "Sidebar" ? "Workspace" : name,
      sidebarSubtitle: "App Router",
      sidebarVariant: "sidebar",
      sidebarSide: "left",
      sidebarCollapsible: "icon",
      sidebarShowTrigger: true,
      sidebarShowRail: true,
      sidebarShowSearch: false,
      sidebarShowBrandHeader: false,
      sidebarNavMode: "static",
      sidebarGroups: [],
    };
    const defaultHeaderRow = buildDefaultSidebarHeaderRow(
      id,
      name === "Sidebar" ? "Workspace" : name,
      "App Router",
    );
    const defaultNavItems: StudioComponentNode[] = [
      {
        id: `${id}-nav-1`,
        nodeType: "component",
        name: "Dashboard",
        label: "Dashboard",
        componentType: "sidebar-item",
        variant: "default",
        layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
        interactionKind: "flow",
        stackTier: "flow",
        propMappings: {
          sidebarItemIcon: "LayoutDashboard",
          sidebarItemLink: "/dashboard",
          sidebarItemBadge: "",
          sidebarItemActive: true,
        },
      },
      {
        id: `${id}-nav-2`,
        nodeType: "component",
        name: "Projects",
        label: "Projects",
        componentType: "sidebar-item",
        variant: "default",
        layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
        interactionKind: "flow",
        stackTier: "flow",
        propMappings: {
          sidebarItemIcon: "Folder",
          sidebarItemLink: "/projects",
          sidebarItemBadge: "",
          sidebarItemActive: false,
        },
      },
      {
        id: `${id}-nav-3`,
        nodeType: "component",
        name: "Settings",
        label: "Settings",
        componentType: "sidebar-item",
        variant: "default",
        layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
        interactionKind: "flow",
        stackTier: "flow",
        propMappings: {
          sidebarItemIcon: "Settings",
          sidebarItemLink: "/settings",
          sidebarItemBadge: "",
          sidebarItemActive: false,
        },
      },
    ];
    const defaultGroup: StudioComponentNode = {
      id: `${id}-grp-main`,
      nodeType: "component",
      name: "Navigation",
      label: "Navigation",
      componentType: "sidebar-group",
      variant: "default",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      interactionKind: "flow",
      stackTier: "flow",
      propMappings: {
        sidebarGroupLabel: "Navigation",
        sidebarGroupCollapsible: false,
      },
      slots: createSidebarGroupSlots(`${id}-grp-main`, "Navigation", defaultNavItems),
    };
    comp.slots = createDefaultSidebarSlots(id, {
      header: createStudioSlotFrame(`${id}-slot-header`, "Sidebar Header", {
        gap: 6,
        children: [defaultHeaderRow],
      }),
      content: createStudioSlotFrame(`${id}-slot-content`, "Sidebar Content", {
        gap: 8,
        children: [defaultGroup],
      }),
    });
  }

  if (componentType === "sidebar-group") {
    const groupLabel = name === "Sidebar Group" ? "Group" : name;
    comp.propMappings = {
      sidebarGroupLabel: groupLabel,
      sidebarGroupCollapsible: false,
    };
    comp.slots = createSidebarGroupSlots(id, groupLabel);
  }

  if (componentType === "sidebar-item") {
    comp.label = name === "Sidebar Item" ? "Menu Item" : name;
    comp.propMappings = {
      sidebarItemIcon: "FileText",
      sidebarItemLink: "#",
      sidebarItemBadge: "",
      sidebarItemActive: false,
    };
  }

  if (componentType === "popover-trigger") {
    comp.label = name === "Popover Trigger" ? "Open Popover" : name;
  }

  if (componentType === "popover-content") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Popover Content", {
        display: "stack-v",
        gap: 8,
        padding: { top: 2, right: 2, bottom: 2, left: 2 },
      }),
    };
  }

  if (componentType === "popover-header") {
    const defaultTitle: StudioComponentNode = {
      id: `${id}-title`,
      nodeType: "component",
      name: "Title",
      label: "Title",
      componentType: "popover-title",
      variant: "default",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      interactionKind: "flow",
      stackTier: "flow",
    };
    const defaultDescription: StudioComponentNode = {
      id: `${id}-desc`,
      nodeType: "component",
      name: "Description text here.",
      label: "Description text here.",
      componentType: "popover-description",
      variant: "default",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      interactionKind: "flow",
      stackTier: "flow",
    };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Popover Header", {
        display: "stack-v",
        gap: 4,
        children: [defaultTitle, defaultDescription],
      }),
    };
  }

  if (componentType === "popover-title") {
    comp.label = name === "Popover Title" ? "Title" : name;
  }

  if (componentType === "popover-description") {
    comp.label = name === "Popover Description" ? "Description text here." : name;
  }

  if (componentType === "overlay-header") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Header Elements", {
        display: "stack-v",
        gap: 4,
        children: [
          {
            id: `${id}-title`,
            nodeType: "component",
            name: "Title",
            label: "Title",
            componentType: "overlay-title",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "overlay",
          },
          {
            id: `${id}-desc`,
            nodeType: "component",
            name: "Description",
            label: "Description text here.",
            componentType: "overlay-description",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "overlay",
          },
        ],
      }),
    };
  }

  if (componentType === "overlay-title") {
    comp.label = name === "Overlay Title" ? "Title" : name;
  }

  if (componentType === "overlay-description") {
    comp.label = name === "Overlay Description" ? "Description text here." : name;
  }

  if (componentType === "link") {
    comp.href = "/";
  }
  if (componentType === "image") {
    comp.alt = name;
  }

  if (spec.defaultInteractionKind === "overlay") {
    const isPopover = componentType === "popover";
    const isDropdownMenu = componentType === "dropdown-menu";
    const isAlertDialog = componentType === "alert-dialog";
    const defaultTitle = isPopover
      ? "Title"
      : isDropdownMenu
        ? "My Account"
        : isAlertDialog
          ? "Are you absolutely sure?"
          : name;
    const defaultDescription = isPopover
      ? "Description text here."
      : isAlertDialog
        ? "This action cannot be undone. This will permanently delete your account and remove your data from our servers."
        : "Configure this overlay in the Studio sub-artboard.";
    comp.overlayConfig = {
      triggerLabel: isPopover ? "Open Popover" : `Open ${name}`,
      title: defaultTitle,
      description: defaultDescription,
      side: componentType === "sheet" ? "right" : componentType === "drawer" ? "bottom" : undefined,
      size: "md",
    };
    comp.slots = {
      overlay: createStudioSlotFrame(`${id}-slot-overlay`, `${name} Overlay Body`, {
        gap: isDropdownMenu ? 0 : isAlertDialog ? 12 : isPopover ? 8 : 4,
        padding: isPopover || isDropdownMenu || isAlertDialog ? undefined : { top: 4, right: 4, bottom: 4, left: 4 },
        children: createDefaultOverlayChildren(
          id,
          componentType,
          defaultTitle,
          defaultDescription,
        ),
      }),
    };
  }

  if (componentType === "card") {
    comp.slots = {
      header: createStudioSlotFrame(`${id}-slot-header`, `${name} Header`, {
        gap: 4,
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
        children: [
          {
            id: `${id}-hdr-title`,
            nodeType: "component",
            name: "Card Title",
            label: "Card Title",
            componentType: "card-title",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
          {
            id: `${id}-hdr-desc`,
            nodeType: "component",
            name: "Card Description",
            label: "Card Description",
            componentType: "card-description",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
          {
            id: `${id}-hdr-action`,
            nodeType: "component",
            name: "Card Action",
            label: "Card Action",
            componentType: "card-action",
            variant: "default",
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-hdr-action-slot-content`, "Card Action", {
                display: "stack-h",
                gap: 4,
                children: [
                  {
                    id: `${id}-hdr-action-btn`,
                    nodeType: "component",
                    name: "Action",
                    label: "Action",
                    componentType: "button",
                    variant: "link",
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
      content: createStudioSlotFrame(`${id}-slot-content`, `${name} Content`, {
        gap: 4,
        children: [
          createSlotTextNode({
            id: `${id}-content-text`,
            name: "Card Content",
            text: "Add your card content here. Edit this text or drop components into the body.",
            fontSize: "sm",
            fontWeight: "normal",
          }),
        ],
      }),
      footer: createStudioSlotFrame(`${id}-slot-footer`, `${name} Footer`, {
        display: "stack-h",
        gap: 8,
        children: [
          {
            id: `${id}-footer-action`,
            nodeType: "component",
            name: "Action",
            label: "Action",
            componentType: "button",
            variant: "default",
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
        ],
      }),
    };
  }

  if (componentType === "card-header") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Card Header", {
        display: "stack-v",
        gap: 4,
        children: [
          {
            id: `${id}-title`,
            nodeType: "component",
            name: "Card Title",
            label: "Card Title",
            componentType: "card-title",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
          {
            id: `${id}-desc`,
            nodeType: "component",
            name: "Card Description",
            label: "Card Description",
            componentType: "card-description",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
          {
            id: `${id}-action`,
            nodeType: "component",
            name: "Card Action",
            label: "Card Action",
            componentType: "card-action",
            variant: "default",
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-action-slot-content`, "Card Action", {
                display: "stack-h",
                gap: 4,
                children: [
                  {
                    id: `${id}-action-btn`,
                    nodeType: "component",
                    name: "Action",
                    label: "Action",
                    componentType: "button",
                    variant: "link",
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

  if (componentType === "card-title") {
    comp.label = name === "Card Title" ? "Card Title" : name;
  }

  if (componentType === "card-description") {
    comp.label = name === "Card Description" ? "Card Description" : name;
  }

  if (componentType === "card-action") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Card Action", {
        display: "stack-h",
        gap: 4,
        children: [
          {
            id: `${id}-btn`,
            nodeType: "component",
            name: "Action",
            label: "Action",
            componentType: "button",
            variant: "link",
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
        ],
      }),
    };
  }

  if (componentType === "card-content") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Card Content", {
        display: "stack-v",
        gap: 4,
        children: [
          createSlotTextNode({
            id: `${id}-text`,
            name: "Card Content",
            text: "Card Content",
            fontSize: "sm",
          }),
        ],
      }),
    };
  }

  if (componentType === "card-footer") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Card Footer", {
        display: "stack-h",
        gap: 8,
        children: [
          createSlotTextNode({
            id: `${id}-text`,
            name: "Card Footer",
            text: "Card Footer",
            fontSize: "sm",
          }),
        ],
      }),
    };
  }

  if (componentType === "form") {
    comp.slots = {
      header: createStudioSlotFrame(`${id}-slot-header`, `${name} Header`, {
        gap: 2,
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
        children: [
          createSlotTextNode({
            id: `${id}-hdr-title`,
            name: "Form Title",
            text: name,
            fontSize: "sm",
            fontWeight: "semibold",
          }),
          createSlotTextNode({
            id: `${id}-hdr-desc`,
            name: "Form Description",
            text: "Fill in details",
            variant: "muted",
            fontSize: "xs",
          }),
        ],
      }),
      content: createStudioSlotFrame(`${id}-slot-content`, `${name} Content`, { gap: 4 }),
      footer: createStudioSlotFrame(`${id}-slot-footer`, `${name} Footer`, {
        display: "stack-h",
        gap: 8,
      }),
    };
  }

  if (componentType === "field") {
    comp.slots = {
      control: createStudioSlotFrame(`${id}-slot-control`, `${name} Control`, {
        gap: 6,
        children: [
          {
            id: `${id}-ctrl-input`,
            nodeType: "component",
            name: "Input",
            label: "Input",
            componentType: "input",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            bindings: {
              hasLabel: { kind: "static", value: false },
              placeholder: { kind: "static", value: "Enter value..." },
            },
          },
        ],
      }),
    };
  }

  if (
    componentType === "scroll-area" ||
    componentType === "aspect-ratio"
  ) {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, `${name} Content`, { gap: 8 }),
    };
  }

  if (componentType === "empty") {
    comp.slots = {
      header: createStudioSlotFrame(`${id}-slot-header`, `${name} Header`, {
        gap: 2,
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
        children: [
          createSlotTextNode({
            id: `${id}-hdr-title`,
            name: "Empty Title",
            text: "No items yet",
            fontSize: "sm",
            fontWeight: "semibold",
          }),
          createSlotTextNode({
            id: `${id}-hdr-desc`,
            name: "Empty Description",
            text: "Create your first item to get started.",
            variant: "muted",
            fontSize: "xs",
          }),
        ],
      }),
      actions: createStudioSlotFrame(`${id}-slot-actions`, `${name} Actions`, {
        display: "stack-h",
        gap: 8,
      }),
    };
  }

  if (componentType === "alert") {
    comp.propMappings = { icon: "Info" };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, `${name} Content`, {
        gap: 2,
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
        children: [
          {
            id: `${id}-title`,
            nodeType: "component",
            name: "Alert Title",
            label: "Heads up!",
            componentType: "alert-title",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
          {
            id: `${id}-desc`,
            nodeType: "component",
            name: "Alert Description",
            label: "You can add components and dependencies to your app using the cli.",
            componentType: "alert-description",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
        ],
      }),
    };
  }

  if (componentType === "alert-title") {
    comp.label = name === "Alert Title" ? "Heads up!" : name;
  }

  if (componentType === "alert-description") {
    comp.label = name === "Alert Description" ? "Alert description" : name;
  }

  if (componentType === "alert-action") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Alert Action", {
        display: "stack-h",
        gap: 4,
      }),
    };
  }

  if (componentType === "select" || componentType === "radio-group" || componentType === "combobox" || componentType === "toggle-group" || componentType === "button-group") {
    comp.collectionConfig = {
      optionsMode: "static",
      options: [
        { id: "opt-1", label: "Option 1", value: "option-1" },
        { id: "opt-2", label: "Option 2", value: "option-2" },
        { id: "opt-3", label: "Option 3", value: "option-3" },
      ],
    };
  }

  if (componentType === "dropdown-menu") {
    comp.collectionConfig = {
      optionsMode: "static",
      options: [
        { id: "menu-1", label: "Edit", value: "edit" },
        { id: "menu-2", label: "Duplicate", value: "duplicate" },
        { id: "menu-3", label: "Delete", value: "delete" },
      ],
    };
  }

  if (componentType === "questionnaire") {
    const buildQuestionItem = (
      suffix: string,
      name: string,
      required: boolean,
      prompt: string,
      description: string,
      choices: Array<{ id: string; label: string; value: string; description?: string }>,
      freeformPlaceholder?: string,
    ): StudioComponentNode => {
      const choiceNodes: StudioComponentNode[] = choices.map((c) => ({
        id: `${id}-${suffix}-${c.id}`,
        nodeType: "component",
        name: c.label,
        label: c.label,
        componentType: "questionnaire-choice",
        variant: "default",
        propMappings: {
          value: c.value,
          ...(c.description ? { descriptionBinding: c.description } : {}),
        },
        bindings: c.description
          ? { description: { kind: "static", value: c.description } }
          : undefined,
        layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
        interactionKind: "flow",
        stackTier: "flow",
      }));
      if (freeformPlaceholder) {
        choiceNodes.push({
          id: `${id}-${suffix}-input`,
          nodeType: "component",
          name: "Another answer",
          label: "Another answer",
          componentType: "questionnaire-input",
          variant: "default",
          propMappings: { placeholder: freeformPlaceholder },
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          interactionKind: "flow",
          stackTier: "flow",
        });
      }
      return {
        id: `${id}-item-${suffix}`,
        nodeType: "component",
        name: `Step: ${name}`,
        label: name,
        componentType: "questionnaire-item",
        variant: "default",
        propMappings: { value: name, required },
        layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
        interactionKind: "flow",
        stackTier: "flow",
        slots: {
          content: createStudioSlotFrame(`${id}-${suffix}-slot`, "Question Parts", {
            display: "stack-v",
            gap: 8,
            children: [
              {
                id: `${id}-${suffix}-title`,
                nodeType: "component",
                name: "Title",
                label: prompt,
                componentType: "questionnaire-title",
                variant: "default",
                layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                interactionKind: "flow",
                stackTier: "flow",
              },
              {
                id: `${id}-${suffix}-desc`,
                nodeType: "component",
                name: "Description",
                label: description,
                componentType: "questionnaire-description",
                variant: "default",
                layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                interactionKind: "flow",
                stackTier: "flow",
              },
              {
                id: `${id}-${suffix}-choices`,
                nodeType: "component",
                name: "Choices",
                label: "Choices",
                componentType: "questionnaire-choices",
                variant: "default",
                layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                interactionKind: "flow",
                stackTier: "flow",
                slots: {
                  content: createStudioSlotFrame(`${id}-${suffix}-choices-slot`, "Choices", {
                    display: "stack-v",
                    gap: 6,
                    children: choiceNodes,
                  }),
                },
              },
              {
                id: `${id}-${suffix}-error`,
                nodeType: "component",
                name: "Error",
                label: "Please select an option.",
                componentType: "questionnaire-error",
                variant: "default",
                layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                interactionKind: "flow",
                stackTier: "flow",
              },
            ],
          }),
        },
      };
    };

    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Questionnaire Parts", {
        display: "stack-v",
        gap: 12,
        children: [
          {
            id: `${id}-progress`,
            nodeType: "component",
            name: "Progress",
            label: "Progress",
            componentType: "questionnaire-progress",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
          buildQuestionItem(
            "direction",
            "direction",
            true,
            "What should we prototype next?",
            "Choose a direction or write your own.",
            [
              {
                id: "delegation",
                label: "Delegation",
                value: "delegation",
                description: "Show how work moves to a specialist.",
              },
              {
                id: "questions",
                label: "Question prompts",
                value: "questions",
                description: "Show choices while the interface waits.",
              },
              { id: "both", label: "Both together", value: "both" },
            ],
            "Type another answer...",
          ),
          buildQuestionItem(
            "detail",
            "detail",
            false,
            "How much detail should it include?",
            "Skip this if you are not sure yet.",
            [
              { id: "focused", label: "Focused", value: "focused" },
              { id: "complete", label: "Complete flow", value: "complete" },
            ],
          ),
          {
            id: `${id}-actions`,
            nodeType: "component",
            name: "Actions",
            label: "Actions",
            componentType: "questionnaire-actions",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-actions-slot`, "Action Buttons", {
                display: "stack-h",
                gap: 8,
                children: [
                  {
                    id: `${id}-prev`,
                    nodeType: "component",
                    name: "Previous",
                    label: "Previous",
                    componentType: "questionnaire-previous",
                    variant: "outline",
                    layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
                    interactionKind: "flow",
                    stackTier: "flow",
                  },
                  {
                    id: `${id}-skip`,
                    nodeType: "component",
                    name: "Skip",
                    label: "Skip",
                    componentType: "questionnaire-skip",
                    variant: "ghost",
                    layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
                    interactionKind: "flow",
                    stackTier: "flow",
                  },
                  {
                    id: `${id}-next`,
                    nodeType: "component",
                    name: "Next",
                    label: "Next",
                    componentType: "questionnaire-next",
                    variant: "default",
                    layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
                    interactionKind: "flow",
                    stackTier: "flow",
                  },
                  {
                    id: `${id}-submit`,
                    nodeType: "component",
                    name: "Submit",
                    label: "Submit",
                    componentType: "questionnaire-submit",
                    variant: "default",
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

  if (
    componentType === "questionnaire-item" ||
    componentType === "questionnaire-choices" ||
    componentType === "questionnaire-actions"
  ) {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Items", {
        display: componentType === "questionnaire-actions" ? "stack-h" : "stack-v",
        gap: 6,
      }),
    };
  }

  if (componentType === "resizable-panel-group") {
    comp.propMappings = { orientation: "horizontal" };
    comp.layout = {
      position: "relative",
      widthMode: "fill",
      heightMode: "hug",
    };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Panels & Handles", {
        display: "stack-h",
        gap: 0,
        children: [
          {
            id: `${id}-panel-1`,
            nodeType: "component",
            name: "Panel One",
            label: "One",
            componentType: "resizable-panel",
            variant: "default",
            propMappings: { defaultSize: 50 },
            layout: { position: "relative", widthMode: "fill", heightMode: "fill" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-panel-1-slot`, "Panel One", {
                display: "stack-v",
                gap: 6,
                padding: { top: 16, right: 16, bottom: 16, left: 16 },
              }),
            },
          },
          {
            id: `${id}-handle-1`,
            nodeType: "component",
            name: "Handle",
            label: "Handle",
            componentType: "resizable-handle",
            variant: "default",
            propMappings: { withHandle: true },
            layout: { position: "relative", widthMode: "hug", heightMode: "fill" },
            interactionKind: "flow",
            stackTier: "flow",
          },
          {
            id: `${id}-panel-2`,
            nodeType: "component",
            name: "Panel Two",
            label: "Two",
            componentType: "resizable-panel",
            variant: "default",
            propMappings: { defaultSize: 50 },
            layout: { position: "relative", widthMode: "fill", heightMode: "fill" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-panel-2-slot`, "Panel Two", {
                display: "stack-v",
                gap: 6,
                padding: { top: 16, right: 16, bottom: 16, left: 16 },
              }),
            },
          },
        ],
      }),
    };
  }

  if (componentType === "resizable-panel") {
    comp.propMappings = { defaultSize: 50 };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Panel Content", {
        display: "stack-v",
        gap: 6,
        padding: { top: 16, right: 16, bottom: 16, left: 16 },
      }),
    };
  }

  if (componentType === "chat") {
    comp.propMappings = {
      chatTitle: "Chat",
      placeholder: "Ask anything...",
      chatShowAvatars: true,
      chatAutoScroll: true,
    };
    comp.slots = createDefaultChatSlots(id);
  }

  if (componentType === "chat-header") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Header Content", {
        display: "stack-h",
        gap: 8,
        children: [
          {
            id: `${id}-icon`,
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
            id: `${id}-title`,
            nodeType: "component",
            name: "Chat Title",
            label: "Chat",
            componentType: "text",
            variant: "default",
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
        ],
      }),
    };
  }

  if (componentType === "chat-message") {
    comp.variant = "assistant";
    comp.propMappings = { chatShowAvatars: true };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Message Content", {
        display: "stack-h",
        gap: 8,
        children: [
          {
            id: `${id}-avatar`,
            nodeType: "component",
            name: "Assistant Avatar",
            label: "AI",
            componentType: "avatar",
            variant: "default",
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
          {
            id: `${id}-text`,
            nodeType: "component",
            name: "Message Text",
            label: "Hello! How can I help?",
            componentType: "text",
            variant: "default",
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
        ],
      }),
    };
  }

  if (componentType === "chat-input") {
    comp.propMappings = { placeholder: "Ask anything..." };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Input Content", {
        display: "stack-h",
        gap: 8,
        children: [
          {
            id: `${id}-field`,
            nodeType: "component",
            name: "Prompt Input",
            label: "Ask anything...",
            componentType: "input",
            variant: "default",
            propMappings: { placeholder: "Ask anything..." },
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
          {
            id: `${id}-send`,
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
        ],
      }),
    };
  }

  if (componentType === "model-selector") {
    comp.propMappings = {
      placeholder: "Ask the agent to change your code...",
      selectedModel: "gpt-5",
      reasoningEffort: "medium",
    };
    comp.slots = createDefaultModelSelectorSlots(id);
  }

  if (componentType === "reasoning") {
    comp.propMappings = {
      reasoningStreaming: false,
      reasoningDuration: "4s",
      reasoningDefaultOpen: true,
    };
    comp.slots = createDefaultReasoningSlots(id);
  }

  if (componentType === "trace-collapsible") {
    comp.propMappings = { reasoningDefaultOpen: true };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Collapsible Parts", {
        display: "stack-v",
        gap: 4,
      }),
    };
  }

  if (componentType === "trace-line") {
    comp.propMappings = { traceStatus: "done" };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Line Parts", {
        display: "stack-h",
        gap: 6,
      }),
    };
  }

  if (componentType === "message-scroller") {
    comp.propMappings = { chatAutoScroll: true };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Messages", {
        display: "stack-v",
        gap: 12,
        padding: { top: 16, right: 16, bottom: 16, left: 16 },
      }),
    };
  }

  if (componentType === "menubar") {
    const buildMenu = (
      suffix: string,
      title: string,
      items: StudioComponentNode[],
    ): StudioComponentNode => ({
      id: `${id}-menu-${suffix}`,
      nodeType: "component",
      name: title,
      label: title,
      componentType: "menubar-menu",
      variant: "default",
      propMappings: { value: suffix },
      layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
      interactionKind: "flow",
      stackTier: "flow",
      slots: {
        trigger: createStudioSlotFrame(`${id}-menu-${suffix}-slot-trigger`, "Trigger", {
          display: "stack-h",
          gap: 0,
          children: [
            {
              id: `${id}-menu-${suffix}-trigger`,
              nodeType: "component",
              name: title,
              label: title,
              componentType: "menubar-trigger",
              variant: "default",
              layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
            },
          ],
        }),
        content: createStudioSlotFrame(`${id}-menu-${suffix}-slot-content`, "Content", {
          display: "stack-v",
          gap: 2,
          children: [
            {
              id: `${id}-menu-${suffix}-content`,
              nodeType: "component",
              name: `${title} Content`,
              label: `${title} Content`,
              componentType: "menubar-content",
              variant: "default",
              layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "overlay",
              slots: {
                content: createStudioSlotFrame(`${id}-menu-${suffix}-content-slot`, "Menu Items", {
                  display: "stack-v",
                  gap: 2,
                  children: items,
                }),
              },
            },
          ],
        }),
      },
    });

    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Menus", {
        display: "stack-h",
        gap: 2,
        children: [
          buildMenu("file", "File", [
            {
              id: `${id}-file-new-tab`,
              nodeType: "component",
              name: "New Tab",
              label: "New Tab",
              componentType: "menubar-item",
              variant: "default",
              propMappings: { shortcut: "⌘T" },
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
            },
            {
              id: `${id}-file-new-win`,
              nodeType: "component",
              name: "New Window",
              label: "New Window",
              componentType: "menubar-item",
              variant: "default",
              propMappings: { shortcut: "⌘N" },
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
            },
            {
              id: `${id}-file-sep`,
              nodeType: "component",
              name: "Separator",
              label: "Separator",
              componentType: "menubar-separator",
              variant: "default",
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
            },
            {
              id: `${id}-file-print`,
              nodeType: "component",
              name: "Print...",
              label: "Print...",
              componentType: "menubar-item",
              variant: "default",
              propMappings: { shortcut: "⌘P" },
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
            },
          ]),
          buildMenu("edit", "Edit", [
            {
              id: `${id}-edit-undo`,
              nodeType: "component",
              name: "Undo",
              label: "Undo",
              componentType: "menubar-item",
              variant: "default",
              propMappings: { shortcut: "⌘Z" },
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
            },
            {
              id: `${id}-edit-redo`,
              nodeType: "component",
              name: "Redo",
              label: "Redo",
              componentType: "menubar-item",
              variant: "default",
              propMappings: { shortcut: "⇧⌘Z" },
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
            },
          ]),
          buildMenu("view", "View", [
            {
              id: `${id}-view-bookmarks`,
              nodeType: "component",
              name: "Always Show Bookmarks Bar",
              label: "Always Show Bookmarks Bar",
              componentType: "menubar-checkbox-item",
              variant: "default",
              propMappings: { defaultChecked: true },
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
            },
            {
              id: `${id}-view-urls`,
              nodeType: "component",
              name: "Always Show Full URLs",
              label: "Always Show Full URLs",
              componentType: "menubar-checkbox-item",
              variant: "default",
              propMappings: { defaultChecked: false },
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
            },
          ]),
        ],
      }),
    };
  }

  if (componentType === "menubar-menu") {
    comp.slots = {
      trigger: createStudioSlotFrame(`${id}-slot-trigger`, "Trigger", {
        display: "stack-h",
        gap: 0,
        children: [
          {
            id: `${id}-trigger`,
            nodeType: "component",
            name: "File",
            label: "File",
            componentType: "menubar-trigger",
            variant: "default",
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
        ],
      }),
      content: createStudioSlotFrame(`${id}-slot-content`, "Content", {
        display: "stack-v",
        gap: 2,
        children: [
          {
            id: `${id}-content`,
            nodeType: "component",
            name: "Menu Content",
            label: "Menu Content",
            componentType: "menubar-content",
            variant: "default",
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "overlay",
            slots: {
              content: createStudioSlotFrame(`${id}-content-slot`, "Menu Items", {
                display: "stack-v",
                gap: 2,
              }),
            },
          },
        ],
      }),
    };
  }

  if (
    componentType === "menubar-content" ||
    componentType === "menubar-group" ||
    componentType === "menubar-radio-group" ||
    componentType === "menubar-sub-content"
  ) {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Items", {
        display: "stack-v",
        gap: 2,
      }),
    };
  }

  if (componentType === "menubar-sub") {
    comp.slots = {
      trigger: createStudioSlotFrame(`${id}-slot-trigger`, "Sub Trigger", {
        display: "stack-h",
        gap: 0,
        children: [
          {
            id: `${id}-sub-trigger`,
            nodeType: "component",
            name: "Share",
            label: "Share",
            componentType: "menubar-sub-trigger",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
        ],
      }),
      content: createStudioSlotFrame(`${id}-slot-content`, "Sub Content", {
        display: "stack-v",
        gap: 2,
        children: [
          {
            id: `${id}-sub-content`,
            nodeType: "component",
            name: "Sub Content",
            label: "Sub Content",
            componentType: "menubar-sub-content",
            variant: "default",
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "overlay",
            slots: {
              content: createStudioSlotFrame(`${id}-sub-content-slot`, "Submenu Items", {
                display: "stack-v",
                gap: 2,
              }),
            },
          },
        ],
      }),
    };
  }

  if (componentType === "breadcrumb") {
    comp.collectionConfig = {
      optionsMode: "static",
      options: [
        { id: "bc-1", label: "Home", value: "/", href: "/" },
        { id: "bc-2", label: "Projects", value: "/projects", href: "/projects" },
        { id: "bc-3", label: "Overview", value: "current" },
      ],
    };
  }

  if (componentType === "table") {
    comp.collectionConfig = {
      emptyText: "No records found",
      columns: [
        { id: "col-name", header: "Name", accessorPath: "name", cellKind: "text" },
        { id: "col-status", header: "Status", accessorPath: "status", cellKind: "badge" },
        { id: "col-updated", header: "Updated", accessorPath: "updatedAt", cellKind: "text" },
      ],
    };
    comp.slots = createDefaultTableSlots(id);
  }

  if (
    componentType === "table-header" ||
    componentType === "table-body" ||
    componentType === "table-footer" ||
    componentType === "table-row" ||
    componentType === "table-head" ||
    componentType === "table-cell" ||
    componentType === "table-caption"
  ) {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Content", {
        display:
          componentType === "table-row" ||
          componentType === "table-head" ||
          componentType === "table-cell" ||
          componentType === "table-caption"
            ? "stack-h"
            : "stack-v",
        gap: componentType === "table-head" || componentType === "table-cell" ? 4 : 0,
      }),
    };
  }

  if (componentType === "tabs-list") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Tabs List", {
        display: "stack-h",
        gap: 2,
        children: [
          {
            id: `${id}-trigger-1`,
            nodeType: "component",
            name: "Overview",
            label: "Overview",
            componentType: "tabs-trigger",
            variant: "default",
            propMappings: { value: "tab-1" },
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
          {
            id: `${id}-trigger-2`,
            nodeType: "component",
            name: "Details",
            label: "Details",
            componentType: "tabs-trigger",
            variant: "default",
            propMappings: { value: "tab-2" },
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
        ],
      }),
    };
  }

  if (componentType === "tabs-trigger") {
    comp.label = name === "Tabs Trigger" ? "Tab" : name;
    comp.propMappings = { value: "tab-1" };
  }

  if (componentType === "tabs-content") {
    comp.propMappings = { value: "tab-1" };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Tab Content", {
        display: "stack-v",
        gap: 4,
      }),
    };
  }

  if (componentType === "attachment") {
    comp.propMappings = {
      attachmentState: "done",
      attachmentSize: "default",
      orientation: "horizontal",
    };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Attachment Parts", {
        display: "stack-h",
        gap: 10,
        children: [
          {
            id: `${id}-media`,
            nodeType: "component",
            name: "Attachment Media",
            label: "Media",
            componentType: "attachment-media",
            variant: "icon",
            propMappings: { icon: "FileText" },
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-media-slot`, "Media Content", {
                display: "stack-h",
                gap: 4,
              }),
            },
          },
          {
            id: `${id}-content`,
            nodeType: "component",
            name: "Attachment Content",
            label: "Content",
            componentType: "attachment-content",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-content-slot`, "Content", {
                display: "stack-v",
                gap: 2,
                children: [
                  {
                    id: `${id}-title`,
                    nodeType: "component",
                    name: "Attachment Title",
                    label: "sales-dashboard.pdf",
                    componentType: "attachment-title",
                    variant: "default",
                    layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                    interactionKind: "flow",
                    stackTier: "flow",
                  },
                  {
                    id: `${id}-desc`,
                    nodeType: "component",
                    name: "Attachment Description",
                    label: "PDF · 2.4 MB",
                    componentType: "attachment-description",
                    variant: "default",
                    layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                    interactionKind: "flow",
                    stackTier: "flow",
                  },
                ],
              }),
            },
          },
          {
            id: `${id}-actions`,
            nodeType: "component",
            name: "Attachment Actions",
            label: "Actions",
            componentType: "attachment-actions",
            variant: "default",
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-actions-slot`, "Actions", {
                display: "stack-h",
                gap: 4,
                children: [
                  {
                    id: `${id}-action-remove`,
                    nodeType: "component",
                    name: "Remove",
                    label: "Remove file",
                    componentType: "attachment-action",
                    variant: "ghost",
                    propMappings: { icon: "X" },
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

  if (componentType === "attachment-group") {
    const a1 = buildDefaultStudioNode({
      id: `${id}-att-1`,
      name: "Attachment 1",
      componentType: "attachment",
    });
    const a2 = buildDefaultStudioNode({
      id: `${id}-att-2`,
      name: "Attachment 2",
      componentType: "attachment",
    });
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Attachments", {
        display: "stack-h",
        gap: 8,
        children: [a1, a2],
      }),
    };
  }

  if (componentType === "attachment-media") {
    comp.variant = "icon";
    comp.propMappings = { icon: "FileText" };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Media Content", {
        display: "stack-h",
        gap: 4,
      }),
    };
  }

  if (componentType === "attachment-content") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Content", {
        display: "stack-v",
        gap: 2,
        children: [
          {
            id: `${id}-title`,
            nodeType: "component",
            name: "Attachment Title",
            label: "sales-dashboard.pdf",
            componentType: "attachment-title",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
          {
            id: `${id}-desc`,
            nodeType: "component",
            name: "Attachment Description",
            label: "PDF · 2.4 MB",
            componentType: "attachment-description",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
        ],
      }),
    };
  }

  if (componentType === "attachment-title") {
    comp.label = name === "Attachment Title" ? "sales-dashboard.pdf" : name;
  }

  if (componentType === "attachment-description") {
    comp.label = name === "Attachment Description" ? "PDF · 2.4 MB" : name;
  }

  if (componentType === "attachment-actions") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Actions", {
        display: "stack-h",
        gap: 4,
      }),
    };
  }

  if (componentType === "attachment-action") {
    comp.label = name === "Attachment Action" ? "Remove file" : name;
    comp.variant = "ghost";
    comp.propMappings = { icon: "X" };
  }

  if (componentType === "attachment-trigger") {
    comp.label = name === "Attachment Trigger" ? "Open attachment" : name;
  }

  if (componentType === "item") {
    comp.variant = "outline";
    comp.propMappings = { itemSize: "default" };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Item Parts", {
        display: "stack-h",
        gap: 12,
        children: [
          {
            id: `${id}-media`,
            nodeType: "component",
            name: "Item Media",
            label: "Media",
            componentType: "item-media",
            variant: "icon",
            propMappings: { icon: "Sparkles" },
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-media-slot`, "Media Content", {
                display: "stack-h",
                gap: 4,
              }),
            },
          },
          {
            id: `${id}-content`,
            nodeType: "component",
            name: "Item Content",
            label: "Content",
            componentType: "item-content",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-content-slot`, "Content", {
                display: "stack-v",
                gap: 4,
                children: [
                  {
                    id: `${id}-title`,
                    nodeType: "component",
                    name: "Item Title",
                    label: "Basic Item",
                    componentType: "item-title",
                    variant: "default",
                    layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                    interactionKind: "flow",
                    stackTier: "flow",
                  },
                  {
                    id: `${id}-desc`,
                    nodeType: "component",
                    name: "Item Description",
                    label: "A simple item with title and description.",
                    componentType: "item-description",
                    variant: "default",
                    layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                    interactionKind: "flow",
                    stackTier: "flow",
                  },
                ],
              }),
            },
          },
          {
            id: `${id}-actions`,
            nodeType: "component",
            name: "Item Actions",
            label: "Actions",
            componentType: "item-actions",
            variant: "default",
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-actions-slot`, "Actions", {
                display: "stack-h",
                gap: 6,
                children: [
                  {
                    id: `${id}-action-btn`,
                    nodeType: "component",
                    name: "Action",
                    label: "Action",
                    componentType: "button",
                    variant: "outline",
                    propMappings: { buttonSize: "sm" },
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

  if (componentType === "item-group") {
    const item1 = buildDefaultStudioNode({
      id: `${id}-item-1`,
      name: "Item 1",
      componentType: "item",
    });
    const item2 = buildDefaultStudioNode({
      id: `${id}-item-2`,
      name: "Item 2",
      componentType: "item",
    });
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Items", {
        display: "stack-v",
        gap: 0,
        children: [item1, item2],
      }),
    };
  }

  if (componentType === "item-media") {
    comp.variant = "icon";
    comp.propMappings = { icon: "Sparkles" };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Media Content", {
        display: "stack-h",
        gap: 4,
      }),
    };
  }

  if (componentType === "item-content") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Content", {
        display: "stack-v",
        gap: 4,
        children: [
          {
            id: `${id}-title`,
            nodeType: "component",
            name: "Item Title",
            label: "Item Title",
            componentType: "item-title",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
          {
            id: `${id}-desc`,
            nodeType: "component",
            name: "Item Description",
            label: "Item description",
            componentType: "item-description",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
        ],
      }),
    };
  }

  if (componentType === "item-title") {
    comp.label = name === "Item Title" ? "Item Title" : name;
  }

  if (componentType === "item-description") {
    comp.label = name === "Item Description" ? "Item description" : name;
  }

  if (componentType === "item-actions" || componentType === "item-header" || componentType === "item-footer") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, name, {
        display: "stack-h",
        gap: 6,
      }),
    };
  }

  if (componentType === "input-otp") {
    comp.propMappings = { maxLength: 6 };
    const makeSlot = (slotId: string, idx: number): StudioComponentNode => ({
      id: slotId,
      nodeType: "component",
      name: `Slot ${idx + 1}`,
      label: `Slot ${idx + 1}`,
      componentType: "input-otp-slot",
      variant: "default",
      propMappings: { slotIndex: idx },
      layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
      interactionKind: "flow",
      stackTier: "flow",
    });
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "OTP Groups", {
        display: "stack-h",
        gap: 8,
        children: [
          {
            id: `${id}-grp-1`,
            nodeType: "component",
            name: "OTP Group 1",
            label: "OTP Group 1",
            componentType: "input-otp-group",
            variant: "default",
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-grp-1-slot`, "OTP Slots", {
                display: "stack-h",
                gap: 0,
                children: [
                  makeSlot(`${id}-slot-0`, 0),
                  makeSlot(`${id}-slot-1`, 1),
                  makeSlot(`${id}-slot-2`, 2),
                ],
              }),
            },
          },
          {
            id: `${id}-sep`,
            nodeType: "component",
            name: "OTP Separator",
            label: "Separator",
            componentType: "input-otp-separator",
            variant: "default",
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
          {
            id: `${id}-grp-2`,
            nodeType: "component",
            name: "OTP Group 2",
            label: "OTP Group 2",
            componentType: "input-otp-group",
            variant: "default",
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-grp-2-slot`, "OTP Slots", {
                display: "stack-h",
                gap: 0,
                children: [
                  makeSlot(`${id}-slot-3`, 3),
                  makeSlot(`${id}-slot-4`, 4),
                  makeSlot(`${id}-slot-5`, 5),
                ],
              }),
            },
          },
        ],
      }),
    };
  }

  if (componentType === "input-otp-group") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "OTP Slots", {
        display: "stack-h",
        gap: 0,
        children: [0, 1, 2].map((idx) => ({
          id: `${id}-slot-${idx}`,
          nodeType: "component" as const,
          name: `Slot ${idx + 1}`,
          label: `Slot ${idx + 1}`,
          componentType: "input-otp-slot" as const,
          variant: "default",
          propMappings: { slotIndex: idx },
          layout: { position: "relative" as const, widthMode: "hug" as const, heightMode: "hug" as const },
          interactionKind: "flow" as const,
          stackTier: "flow" as const,
        })),
      }),
    };
  }

  if (componentType === "input-otp-slot") {
    comp.propMappings = { slotIndex: 0 };
  }

  if (componentType === "input-group") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Input Group Parts", {
        display: "stack-h",
        gap: 0,
        children: [
          {
            id: `${id}-input`,
            nodeType: "component",
            name: "Input Group Input",
            label: "Search...",
            componentType: "input-group-input",
            variant: "default",
            propMappings: { placeholder: "Search..." },
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
          {
            id: `${id}-addon`,
            nodeType: "component",
            name: "Input Group Addon",
            label: "Addon",
            componentType: "input-group-addon",
            variant: "default",
            propMappings: { addonAlign: "inline-end" },
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-addon-slot`, "Addon Content", {
                display: "stack-h",
                gap: 4,
                children: [
                  {
                    id: `${id}-text`,
                    nodeType: "component",
                    name: "Input Group Text",
                    label: "",
                    componentType: "input-group-text",
                    variant: "default",
                    propMappings: { icon: "Search" },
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

  if (componentType === "input-group-input") {
    comp.label = name === "Input Group Input" ? "Search..." : name;
    comp.propMappings = { placeholder: comp.label };
  }

  if (componentType === "input-group-textarea") {
    comp.label = name === "Input Group Textarea" ? "Enter message..." : name;
    comp.propMappings = { placeholder: comp.label };
  }

  if (componentType === "input-group-addon") {
    comp.propMappings = { addonAlign: "inline-start" };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Addon Content", {
        display: "stack-h",
        gap: 4,
      }),
    };
  }

  if (componentType === "input-group-button") {
    comp.label = name === "Input Group Button" ? "Action" : name;
    comp.variant = "ghost";
    comp.propMappings = { inputGroupButtonSize: "xs" };
  }

  if (componentType === "input-group-text") {
    comp.label = name === "Input Group Text" ? "https://" : name;
  }

  if (componentType === "combobox") {
    comp.slots = {
      input: createStudioSlotFrame(`${id}-slot-input`, "Combobox Input", {
        display: "stack-v",
        gap: 0,
        children: [
          {
            id: `${id}-input`,
            nodeType: "component",
            name: "Combobox Input",
            label: "Select a framework",
            componentType: "combobox-input",
            variant: "default",
            propMappings: { placeholder: "Select a framework" },
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
        ],
      }),
      content: createStudioSlotFrame(`${id}-slot-content`, "Combobox Content", {
        display: "stack-v",
        gap: 0,
        children: [
          {
            id: `${id}-content`,
            nodeType: "component",
            name: "Combobox Content",
            label: "Combobox Content",
            componentType: "combobox-content",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-content-slot`, "Popup Content", {
                display: "stack-v",
                gap: 2,
                children: [
                  {
                    id: `${id}-empty`,
                    nodeType: "component",
                    name: "Combobox Empty",
                    label: "No items found.",
                    componentType: "combobox-empty",
                    variant: "default",
                    layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                    interactionKind: "flow",
                    stackTier: "flow",
                  },
                  {
                    id: `${id}-list`,
                    nodeType: "component",
                    name: "Combobox List",
                    label: "Combobox List",
                    componentType: "combobox-list",
                    variant: "default",
                    layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                    interactionKind: "flow",
                    stackTier: "flow",
                    slots: {
                      content: createStudioSlotFrame(`${id}-list-slot`, "List Items", {
                        display: "stack-v",
                        gap: 2,
                        children: [
                          {
                            id: `${id}-item-1`,
                            nodeType: "component",
                            name: "Next.js",
                            label: "Next.js",
                            componentType: "combobox-item",
                            variant: "default",
                            propMappings: { value: "next" },
                            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                            interactionKind: "flow",
                            stackTier: "flow",
                          },
                          {
                            id: `${id}-item-2`,
                            nodeType: "component",
                            name: "SvelteKit",
                            label: "SvelteKit",
                            componentType: "combobox-item",
                            variant: "default",
                            propMappings: { value: "sveltekit" },
                            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                            interactionKind: "flow",
                            stackTier: "flow",
                          },
                          {
                            id: `${id}-item-3`,
                            nodeType: "component",
                            name: "Nuxt.js",
                            label: "Nuxt.js",
                            componentType: "combobox-item",
                            variant: "default",
                            propMappings: { value: "nuxt" },
                            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                            interactionKind: "flow",
                            stackTier: "flow",
                          },
                        ],
                      }),
                    },
                  },
                ],
              }),
            },
          },
        ],
      }),
    };
  }

  if (componentType === "combobox-input") {
    comp.label = name === "Combobox Input" ? "Select a framework" : name;
    comp.propMappings = { placeholder: comp.label };
  }

  if (componentType === "combobox-content") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Popup Content", {
        display: "stack-v",
        gap: 2,
      }),
    };
  }

  if (componentType === "combobox-empty") {
    comp.label = name === "Combobox Empty" ? "No items found." : name;
  }

  if (componentType === "combobox-list") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "List Items", {
        display: "stack-v",
        gap: 2,
      }),
    };
  }

  if (componentType === "combobox-group") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Group Items", {
        display: "stack-v",
        gap: 2,
      }),
    };
  }

  if (componentType === "combobox-label") {
    comp.label = name === "Combobox Label" ? "Frameworks" : name;
  }

  if (componentType === "combobox-item") {
    comp.label = name === "Combobox Item" ? "Item" : name;
    comp.propMappings = { value: id };
  }

  if (componentType === "radio-group") {
    comp.propMappings = { defaultValue: "option-one" };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Radio Items", {
        display: "stack-v",
        gap: 8,
        children: [
          {
            id: `${id}-item-1`,
            nodeType: "component",
            name: "Option One",
            label: "Option One",
            componentType: "radio-group-item",
            variant: "default",
            propMappings: { value: "option-one" },
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
          {
            id: `${id}-item-2`,
            nodeType: "component",
            name: "Option Two",
            label: "Option Two",
            componentType: "radio-group-item",
            variant: "default",
            propMappings: { value: "option-two" },
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
        ],
      }),
    };
  }

  if (componentType === "radio-group-item") {
    comp.label = name === "Radio Group Item" ? "Option" : name;
    comp.propMappings = { value: id };
  }

  if (componentType === "select") {
    comp.slots = {
      trigger: createStudioSlotFrame(`${id}-slot-trigger`, "Select Trigger", {
        display: "stack-v",
        gap: 0,
        children: [
          {
            id: `${id}-trigger`,
            nodeType: "component",
            name: "Select Trigger",
            label: "Select Trigger",
            componentType: "select-trigger",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-trigger-slot`, "Trigger Value", {
                display: "stack-h",
                gap: 4,
                children: [
                  {
                    id: `${id}-value`,
                    nodeType: "component",
                    name: "Select Value",
                    label: "Select an option",
                    componentType: "select-value",
                    variant: "default",
                    propMappings: { placeholder: "Select an option" },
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
      content: createStudioSlotFrame(`${id}-slot-content`, "Select Content", {
        display: "stack-v",
        gap: 0,
        children: [
          {
            id: `${id}-content`,
            nodeType: "component",
            name: "Select Content",
            label: "Select Content",
            componentType: "select-content",
            variant: "default",
            propMappings: { alignItemWithTrigger: true },
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-content-slot`, "Select Items", {
                display: "stack-v",
                gap: 2,
                children: [
                  {
                    id: `${id}-group-1`,
                    nodeType: "component",
                    name: "Select Group",
                    label: "Options",
                    componentType: "select-group",
                    variant: "default",
                    layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                    interactionKind: "flow",
                    stackTier: "flow",
                    slots: {
                      content: createStudioSlotFrame(`${id}-group-1-slot`, "Group Items", {
                        display: "stack-v",
                        gap: 2,
                        children: [
                          {
                            id: `${id}-label-1`,
                            nodeType: "component",
                            name: "Options",
                            label: "Options",
                            componentType: "select-label",
                            variant: "default",
                            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                            interactionKind: "flow",
                            stackTier: "flow",
                          },
                          {
                            id: `${id}-item-1`,
                            nodeType: "component",
                            name: "Light",
                            label: "Light",
                            componentType: "select-item",
                            variant: "default",
                            propMappings: { value: "light" },
                            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                            interactionKind: "flow",
                            stackTier: "flow",
                          },
                          {
                            id: `${id}-item-2`,
                            nodeType: "component",
                            name: "Dark",
                            label: "Dark",
                            componentType: "select-item",
                            variant: "default",
                            propMappings: { value: "dark" },
                            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                            interactionKind: "flow",
                            stackTier: "flow",
                          },
                          {
                            id: `${id}-item-3`,
                            nodeType: "component",
                            name: "System",
                            label: "System",
                            componentType: "select-item",
                            variant: "default",
                            propMappings: { value: "system" },
                            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                            interactionKind: "flow",
                            stackTier: "flow",
                          },
                        ],
                      }),
                    },
                  },
                ],
              }),
            },
          },
        ],
      }),
    };
  }

  if (componentType === "select-trigger") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Trigger Value", {
        display: "stack-h",
        gap: 4,
        children: [
          {
            id: `${id}-value`,
            nodeType: "component",
            name: "Select Value",
            label: "Select an option",
            componentType: "select-value",
            variant: "default",
            propMappings: { placeholder: "Select an option" },
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
        ],
      }),
    };
  }

  if (componentType === "select-value") {
    comp.label = name === "Select Value" ? "Select an option" : name;
    comp.propMappings = { placeholder: comp.label };
  }

  if (componentType === "select-content") {
    comp.propMappings = { alignItemWithTrigger: true };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Select Items", {
        display: "stack-v",
        gap: 2,
      }),
    };
  }

  if (componentType === "select-group") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Group Items", {
        display: "stack-v",
        gap: 2,
      }),
    };
  }

  if (componentType === "select-label") {
    comp.label = name === "Select Label" ? "Options" : name;
  }

  if (componentType === "select-item") {
    comp.label = name === "Select Item" ? "Option" : name;
    comp.propMappings = { value: "option-1" };
  }

  if (componentType === "accordion-item") {
    comp.propMappings = { value: "acc-1" };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Accordion Item", {
        display: "stack-v",
        gap: 0,
        children: [
          {
            id: `${id}-trigger`,
            nodeType: "component",
            name: "Section Title",
            label: "Section Title",
            componentType: "accordion-trigger",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
          {
            id: `${id}-content`,
            nodeType: "component",
            name: "Section Content",
            label: "Expandable body",
            componentType: "accordion-content",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-content-slot`, "Section Body", {
                display: "stack-v",
                gap: 8,
              }),
            },
          },
        ],
      }),
    };
  }

  if (componentType === "accordion-trigger") {
    comp.label = name === "Accordion Trigger" ? "Section Title" : name;
  }

  if (componentType === "collapsible") {
    comp.propMappings = { defaultOpen: true };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Collapsible Parts", {
        display: "stack-v",
        gap: 4,
        children: [
          {
            id: `${id}-trigger`,
            nodeType: "component",
            name: "Collapsible Trigger",
            label: name === "Collapsible" ? "Toggle details" : name,
            componentType: "collapsible-trigger",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
          },
          {
            id: `${id}-content`,
            nodeType: "component",
            name: "Collapsible Content",
            label: "Collapsible content",
            componentType: "collapsible-content",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "flow",
            slots: {
              content: createStudioSlotFrame(`${id}-content-slot`, "Collapsible Body", {
                display: "stack-v",
                gap: 8,
              }),
            },
          },
        ],
      }),
    };
  }

  if (componentType === "collapsible-trigger") {
    comp.label = name === "Collapsible Trigger" ? "Toggle details" : name;
  }

  if (componentType === "collapsible-content") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Collapsible Content", {
        display: "stack-v",
        gap: 8,
      }),
    };
  }

  if (componentType === "accordion-content") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Accordion Content", {
        display: "stack-v",
        gap: 8,
      }),
    };
  }

  if (spec.defaultInteractionKind === "expandable") {
    if (componentType === "tabs") {
      comp.expandableConfig = {
        defaultExpanded: true,
        defaultActiveTabId: "tab-1",
        items: [
          { id: "tab-1", label: "Overview", content: "Overview content", elements: [] },
          { id: "tab-2", label: "Details", content: "Details content", elements: [] },
        ],
      };
      comp.slots = {
        list: createStudioSlotFrame(`${id}-slot-list`, "Tabs List", {
          display: "stack-h",
          gap: 4,
          children: [
            {
              id: `${id}-list`,
              nodeType: "component",
              name: "Tabs List",
              label: "Tabs List",
              componentType: "tabs-list",
              variant: "default",
              layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
              slots: {
                content: createStudioSlotFrame(`${id}-list-slot-content`, "Tabs Triggers", {
                  display: "stack-h",
                  gap: 2,
                  children: [
                    {
                      id: `${id}-trigger-1`,
                      nodeType: "component",
                      name: "Overview",
                      label: "Overview",
                      componentType: "tabs-trigger",
                      variant: "default",
                      propMappings: { value: "tab-1" },
                      layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
                      interactionKind: "flow",
                      stackTier: "flow",
                    },
                    {
                      id: `${id}-trigger-2`,
                      nodeType: "component",
                      name: "Details",
                      label: "Details",
                      componentType: "tabs-trigger",
                      variant: "default",
                      propMappings: { value: "tab-2" },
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
        content: createStudioSlotFrame(`${id}-slot-content`, "Tabs Content", {
          display: "stack-v",
          gap: 8,
          children: [
            {
              id: `${id}-content-1`,
              nodeType: "component",
              name: "Overview Content",
              label: "Overview content",
              componentType: "tabs-content",
              variant: "default",
              propMappings: { value: "tab-1" },
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
              slots: {
                content: createStudioSlotFrame(`${id}-content-1-slot`, "Tab: Overview", {
                  display: "stack-v",
                  gap: 4,
                }),
              },
            },
            {
              id: `${id}-content-2`,
              nodeType: "component",
              name: "Details Content",
              label: "Details content",
              componentType: "tabs-content",
              variant: "default",
              propMappings: { value: "tab-2" },
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
              slots: {
                content: createStudioSlotFrame(`${id}-content-2-slot`, "Tab: Details", {
                  display: "stack-v",
                  gap: 4,
                }),
              },
            },
          ],
        }),
      };
    } else if (componentType === "accordion") {
      comp.expandableConfig = {
        defaultExpanded: true,
        items: [
          { id: "acc-1", label: "Section 1", content: "Expandable body 1", elements: [] },
          { id: "acc-2", label: "Section 2", content: "Expandable body 2", elements: [] },
        ],
      };
      comp.slots = {
        content: createStudioSlotFrame(`${id}-slot-content`, "Accordion Items", {
          display: "stack-v",
          gap: 0,
          children: [
            {
              id: `${id}-item-1`,
              nodeType: "component",
              name: "Section 1",
              label: "Section 1",
              componentType: "accordion-item",
              variant: "default",
              propMappings: { value: "acc-1" },
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
              slots: {
                content: createStudioSlotFrame(`${id}-item-1-slot`, "Section 1", {
                  display: "stack-v",
                  gap: 0,
                  children: [
                    {
                      id: `${id}-trigger-1`,
                      nodeType: "component",
                      name: "Section 1",
                      label: "Section 1",
                      componentType: "accordion-trigger",
                      variant: "default",
                      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                      interactionKind: "flow",
                      stackTier: "flow",
                    },
                    {
                      id: `${id}-content-1`,
                      nodeType: "component",
                      name: "Section 1 Content",
                      label: "Expandable body 1",
                      componentType: "accordion-content",
                      variant: "default",
                      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                      interactionKind: "flow",
                      stackTier: "flow",
                      slots: {
                        content: createStudioSlotFrame(`${id}-content-1-slot`, "Section 1 Body", {
                          display: "stack-v",
                          gap: 8,
                        }),
                      },
                    },
                  ],
                }),
              },
            },
            {
              id: `${id}-item-2`,
              nodeType: "component",
              name: "Section 2",
              label: "Section 2",
              componentType: "accordion-item",
              variant: "default",
              propMappings: { value: "acc-2" },
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
              slots: {
                content: createStudioSlotFrame(`${id}-item-2-slot`, "Section 2", {
                  display: "stack-v",
                  gap: 0,
                  children: [
                    {
                      id: `${id}-trigger-2`,
                      nodeType: "component",
                      name: "Section 2",
                      label: "Section 2",
                      componentType: "accordion-trigger",
                      variant: "default",
                      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                      interactionKind: "flow",
                      stackTier: "flow",
                    },
                    {
                      id: `${id}-content-2`,
                      nodeType: "component",
                      name: "Section 2 Content",
                      label: "Expandable body 2",
                      componentType: "accordion-content",
                      variant: "default",
                      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                      interactionKind: "flow",
                      stackTier: "flow",
                      slots: {
                        content: createStudioSlotFrame(`${id}-content-2-slot`, "Section 2 Body", {
                          display: "stack-v",
                          gap: 8,
                        }),
                      },
                    },
                  ],
                }),
              },
            },
          ],
        }),
      };
    }
  }

  return comp;
}

export function buildDefaultPageStudioRoot(
  pageName: string,
  isLayout: boolean = false,
): StudioFrameNode {
  const rootId = `root-${isLayout ? "layout" : "page"}-${pageName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "main"}`;
  const children: StudioNode[] = isLayout
    ? [
      {
        id: `children-slot-${rootId}`,
        nodeType: "children-slot",
        name: "{children}",
        label: "Page Content ({children})",
        layout: {
          position: "relative",
          widthMode: "fill",
          heightMode: "fill",
          minHeight: "360px",
        },
      },
    ]
    : [];

  return {
    id: rootId,
    nodeType: "frame",
    name: isLayout ? "Layout Shell" : "Page Root",
    label: isLayout ? "Layout Shell" : "Page Root",
    renderMode: isLayout ? "server" : "client",
    htmlTag: isLayout ? "div" : "main",
    layout: {
      position: "relative",
      widthMode: "fill",
      heightMode: "fill",
      overflow: "visible",
    },
    frameLayout: {
      display: "stack-v",
      gap: 0,
      wrap: false,
      padding: isLayout
        ? { top: 0, right: 0, bottom: 0, left: 0 }
        : { top: 24, right: 24, bottom: 24, left: 24 },
      alignItems: "stretch",
      justifyContent: "start",
    },
    children,
  };
}

const FRAME_LIKE_COMPONENT_TYPES = new Set<ComponentBindingType>([
  "frame",
  "stack-v",
  "stack-h",
  "container",
  "div",
]);

const STRUCTURED_SLOT_COMPONENT_TYPES = new Set<ComponentBindingType>([
  "chat",
  "table",
  "sidebar",
  "tabs",
  "accordion",
  "model-selector",
  "reasoning",
  "questionnaire",
  "menubar",
  "select",
  "combobox",
  "input-group",
  "input-otp",
]);

function getDefaultLabelForComponentType(
  componentType: ComponentBindingType,
  customComponentName?: string,
): string {
  if (customComponentName) return customComponentName;
  switch (componentType) {
    case "stack-v":
      return "Stack";
    case "stack-h":
      return "Row Stack";
    case "div":
      return "Div";
    case "frame":
      return "Frame";
    case "container":
      return "Box";
    case "children-slot":
      return "{children}";
    default: {
      const spec = getLegoComponentSpec(componentType);
      return spec?.label || componentType;
    }
  }
}

function isGenericNodeLabel(node: StudioNode): boolean {
  const raw = (node.label || node.name || "").trim().toLowerCase();
  if (!raw) return true;
  if (node.nodeType === "frame") {
    return (
      raw === "stack" ||
      raw === "row stack" ||
      raw === "div" ||
      raw === "frame" ||
      raw === "box" ||
      raw === "group" ||
      raw === "container"
    );
  }
  if (node.nodeType === "component") {
    const spec = getLegoComponentSpec(node.componentType);
    return (
      raw === node.componentType.toLowerCase() ||
      raw === (spec?.label || "").toLowerCase()
    );
  }
  return false;
}

/**
 * Converts an existing StudioNode (frame or component) into a different
 * componentType (or custom component) while preserving its ID, layout, styles,
 * conditional/motion rules, compatible bindings, and nested children/slots.
 */
export function convertStudioNodeComponentType(
  node: StudioNode,
  targetType: ComponentBindingType,
  options?: {
    customComponentId?: string;
    customComponentName?: string;
  },
): StudioNode {
  if (node.nodeType === "children-slot" || targetType === "children-slot") {
    return node;
  }

  const nextDefaultLabel = getDefaultLabelForComponentType(
    targetType,
    options?.customComponentName,
  );
  const preserveUserLabel = !isGenericNodeLabel(node);
  const nextName = preserveUserLabel ? node.name : nextDefaultLabel;
  const nextLabel = preserveUserLabel ? node.label || node.name : nextDefaultLabel;

  const baseLayout =
    isSidebarStudioNode(node) && targetType !== "sidebar"
      ? {
          ...node.layout,
          position: "relative" as const,
          pins: undefined,
        }
      : node.layout;

  const preservedBase = {
    ...(node.locked !== undefined ? { locked: node.locked } : {}),
    ...(node.hidden !== undefined ? { hidden: node.hidden } : {}),
    ...(node.linkTo !== undefined ? { linkTo: node.linkTo } : {}),
    ...(node.repeat !== undefined ? { repeat: node.repeat } : {}),
    layout: baseLayout,
    ...(node.responsive !== undefined ? { responsive: node.responsive } : {}),
    ...(node.style !== undefined ? { style: node.style } : {}),
    ...(node.motionPreset !== undefined ? { motionPreset: node.motionPreset } : {}),
    ...(node.visibilityRule !== undefined ? { visibilityRule: node.visibilityRule } : {}),
    ...(node.stackTier !== undefined ? { stackTier: node.stackTier } : {}),
    ...(node.zOrder !== undefined ? { zOrder: node.zOrder } : {}),
    ...(node.dataset !== undefined ? { dataset: node.dataset } : {}),
    ...(node.renderMode !== undefined ? { renderMode: node.renderMode } : {}),
    ...(node.htmlTag !== undefined ? { htmlTag: node.htmlTag } : {}),
    ...(node.eventBindings !== undefined ? { eventBindings: node.eventBindings } : {}),
  };

  if (FRAME_LIKE_COMPONENT_TYPES.has(targetType)) {
    const displayOverride: Partial<StudioFrameNode["frameLayout"]> =
      targetType === "stack-h"
        ? { display: "stack-h" }
        : targetType === "stack-v"
          ? { display: "stack-v" }
          : {};

    if (node.nodeType === "frame") {
      return {
        ...node,
        name: nextName,
        label: nextLabel,
        ...(targetType === "div" ? { htmlTag: "div" as const } : {}),
        frameLayout: {
          ...node.frameLayout,
          ...displayOverride,
        },
      };
    }

    const freshFrame = buildDefaultStudioNode({
      id: node.id,
      name: nextName,
      componentType: targetType,
    }) as StudioFrameNode;

    const liftedChildren: StudioNode[] = node.slots?.content
      ? [...node.slots.content.children]
      : node.slots
        ? Object.values(node.slots).flatMap((slotFrame) => slotFrame.children)
        : [];

    return {
      ...freshFrame,
      ...preservedBase,
      name: nextName,
      label: nextLabel,
      ...(targetType === "div" ? { htmlTag: "div" as const } : {}),
      frameLayout: node.frameLayout
        ? { ...node.frameLayout, ...displayOverride }
        : freshFrame.frameLayout,
      children: liftedChildren,
    };
  }

  if (
    node.nodeType === "component" &&
    node.componentType === targetType &&
    node.customComponentId === options?.customComponentId
  ) {
    return node;
  }

  const freshComp = buildDefaultStudioNode({
    id: node.id,
    name: nextName,
    componentType: targetType,
    customComponentId: options?.customComponentId,
  }) as StudioComponentNode;

  let nextSlots = freshComp.slots;
  if (nextSlots) {
    const incomingChildren: StudioNode[] =
      node.nodeType === "frame"
        ? [...node.children]
        : node.slots?.content?.children.length
          ? [...node.slots.content.children]
          : [];
    if (incomingChildren.length > 0) {
      if (nextSlots.content && !STRUCTURED_SLOT_COMPONENT_TYPES.has(targetType)) {
        nextSlots = {
          ...nextSlots,
          content: {
            ...nextSlots.content,
            children: incomingChildren,
          },
        };
      } else if (nextSlots.overlay && nextSlots.overlay.children.length === 0) {
        nextSlots = {
          ...nextSlots,
          overlay: {
            ...nextSlots.overlay,
            children: incomingChildren,
          },
        };
      }
    }
  }

  const nextComp: StudioComponentNode = {
    ...freshComp,
    ...preservedBase,
    name: nextName,
    label: nextLabel,
    ...(nextSlots ? { slots: nextSlots } : {}),
    ...(supportsFrameLayout(freshComp) && node.frameLayout
      ? { frameLayout: node.frameLayout }
      : {}),
    ...(node.nodeType === "component"
      ? {
          ...(node.placeholder !== undefined ? { placeholder: node.placeholder } : {}),
          ...(node.description !== undefined ? { description: node.description } : {}),
          ...(node.valueStateName !== undefined ? { valueStateName: node.valueStateName } : {}),
          ...(node.valueStateId !== undefined ? { valueStateId: node.valueStateId } : {}),
          ...(node.valueSourceType !== undefined ? { valueSourceType: node.valueSourceType } : {}),
          ...(node.valueStoreName !== undefined ? { valueStoreName: node.valueStoreName } : {}),
          ...(node.disabledStateName !== undefined
            ? { disabledStateName: node.disabledStateName }
            : {}),
          ...(node.disabledStoreName !== undefined
            ? { disabledStoreName: node.disabledStoreName }
            : {}),
          ...(node.loadingStateName !== undefined
            ? { loadingStateName: node.loadingStateName }
            : {}),
          ...(node.loadingStoreName !== undefined
            ? { loadingStoreName: node.loadingStoreName }
            : {}),
          ...(node.triggerEvent !== undefined ? { triggerEvent: node.triggerEvent } : {}),
          ...(node.actionId !== undefined ? { actionId: node.actionId } : {}),
          ...(node.actionName !== undefined ? { actionName: node.actionName } : {}),
          ...(node.href !== undefined ? { href: node.href } : {}),
          ...(node.src !== undefined ? { src: node.src } : {}),
          ...(node.alt !== undefined ? { alt: node.alt } : {}),
          ...(node.bindings || freshComp.bindings
            ? {
                bindings: {
                  ...(freshComp.bindings || {}),
                  ...(node.bindings || {}),
                },
              }
            : {}),
        }
      : {}),
  };

  return isSidebarStudioNode(nextComp) ? sanitizeSidebarStudioNode(nextComp) : nextComp;
}
