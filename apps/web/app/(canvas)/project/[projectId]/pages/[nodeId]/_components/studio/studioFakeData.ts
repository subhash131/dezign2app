import {
  StudioComponentNode,
  buildDefaultStudioNode,
  createDefaultSidebarSlots,
  createStudioSlotFrame,
} from "@workspace/canvas";

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function buildSidebarFakeDataPatch(
  node: StudioComponentNode,
): Partial<StudioComponentNode> {
  const baseSlots = createDefaultSidebarSlots(node.id, node.slots);

  const headerRow = {
    id: uid("sb-hdr-row"),
    nodeType: "frame" as const,
    name: "Header Row",
    label: "Header Row",
    layout: {
      position: "relative" as const,
      widthMode: "fill" as const,
      heightMode: "hug" as const,
      overflow: "visible" as const,
    },
    frameLayout: {
      display: "stack-h" as const,
      gap: 6,
      wrap: false,
      padding: { top: 2, right: 4, bottom: 2, left: 4 },
      alignItems: "center" as const,
      justifyContent: "between" as const,
    },
    children: [
      (() => {
        const brandTitle = buildDefaultStudioNode({
          id: uid("sb-hdr-title"),
          name: "Brand Title",
          componentType: "text",
        }) as StudioComponentNode;
        brandTitle.label = "Acme Inc";
        brandTitle.bindings = {
          text: { kind: "static", value: "Acme Inc" },
        };
        return brandTitle;
      })(),
      buildDefaultStudioNode({
        id: uid("sb-hdr-trigger"),
        name: "Sidebar Trigger",
        componentType: "sidebar-trigger",
      }) as StudioComponentNode,
    ],
  };

  const searchInput = buildDefaultStudioNode({
    id: uid("sb-hdr-search"),
    name: "Search Input",
    componentType: "input",
  }) as StudioComponentNode;
  searchInput.label = "";
  searchInput.placeholder = "Search...";
  searchInput.propMappings = {
    ...(searchInput.propMappings || {}),
    placeholder: "Search...",
  };

  const planBadge = buildDefaultStudioNode({
    id: uid("sb-hdr-badge"),
    name: "Workspace Plan",
    componentType: "badge",
  }) as StudioComponentNode;
  planBadge.label = "Enterprise";
  planBadge.variant = "secondary";
  planBadge.bindings = {
    label: { kind: "static", value: "Enterprise" },
  };

  const statusText = buildDefaultStudioNode({
    id: uid("sb-cnt-note"),
    name: "Quick Tip",
    componentType: "text",
  }) as StudioComponentNode;
  statusText.label = "99.9% Uptime · All systems normal";
  statusText.variant = "muted";
  statusText.bindings = {
    text: { kind: "static", value: "99.9% Uptime · All systems normal" },
  };

  const userRow = {
    id: uid("sb-ftr-row"),
    nodeType: "frame" as const,
    name: "User Profile",
    label: "User Profile",
    layout: {
      position: "relative" as const,
      widthMode: "fill" as const,
      heightMode: "hug" as const,
      overflow: "visible" as const,
    },
    frameLayout: {
      display: "stack-h" as const,
      gap: 8,
      wrap: false,
      padding: { top: 4, right: 4, bottom: 4, left: 4 },
      alignItems: "center" as const,
      justifyContent: "between" as const,
    },
    children: [
      (() => {
        const av = buildDefaultStudioNode({
          id: uid("sb-ftr-av"),
          name: "Alex Morgan",
          componentType: "avatar",
        }) as StudioComponentNode;
        av.label = "Alex Morgan";
        av.bindings = {
          fallback: { kind: "static", value: "AM" },
        };
        return av;
      })(),
      (() => {
        const userLabel = buildDefaultStudioNode({
          id: uid("sb-ftr-name"),
          name: "User Info",
          componentType: "text",
        }) as StudioComponentNode;
        userLabel.label = "alex@acme.io";
        userLabel.bindings = {
          text: { kind: "static", value: "alex@acme.io" },
        };
        return userLabel;
      })(),
    ],
  };

  const makeSidebarItem = (
    itemName: string,
    icon: string,
    link: string,
    opts?: { badge?: string; isActive?: boolean },
  ): StudioComponentNode => {
    const item = buildDefaultStudioNode({
      id: uid("sb-item"),
      name: itemName,
      componentType: "sidebar-item",
    }) as StudioComponentNode;
    item.label = itemName;
    item.propMappings = {
      sidebarItemIcon: icon,
      sidebarItemLink: link,
      sidebarItemBadge: opts?.badge || "",
      sidebarItemActive: Boolean(opts?.isActive),
    };
    return item;
  };

  const makeSidebarGroup = (
    groupLabel: string,
    items: StudioComponentNode[],
  ): StudioComponentNode => {
    const grp = buildDefaultStudioNode({
      id: uid("sb-grp"),
      name: groupLabel,
      componentType: "sidebar-group",
    }) as StudioComponentNode;
    grp.label = groupLabel;
    grp.propMappings = {
      ...(grp.propMappings || {}),
      sidebarGroupLabel: groupLabel,
    };
    if (grp.slots?.content) {
      grp.slots = {
        ...grp.slots,
        content: {
          ...grp.slots.content,
          children: items,
        },
      };
    }
    return grp;
  };

  const platformGroup = makeSidebarGroup("Platform", [
    makeSidebarItem("Playground", "Terminal", "/playground", { isActive: true }),
    makeSidebarItem("Models", "Bot", "/models", { badge: "3" }),
    makeSidebarItem("Documentation", "BookOpen", "/docs"),
    makeSidebarItem("Settings", "Settings", "/settings"),
  ]);

  const projectsGroup = makeSidebarGroup("Projects", [
    makeSidebarItem("Design Engineering", "Frame", "/projects/design"),
    makeSidebarItem("Sales & Marketing", "PieChart", "/projects/sales", { badge: "New" }),
    makeSidebarItem("Travel", "Map", "/projects/travel"),
  ]);

  return {
    label: node.label === "AppSidebar" ? "Sidebar" : node.label || "Sidebar",
    variant: node.propMappings?.sidebarVariant || "sidebar",
    propMappings: {
      ...(node.propMappings || {}),
      sidebarTitle: "Acme Inc",
      sidebarSubtitle: "Enterprise",
      sidebarVariant: node.propMappings?.sidebarVariant || "sidebar",
      sidebarSide: node.propMappings?.sidebarSide || "left",
      sidebarCollapsible: node.propMappings?.sidebarCollapsible || "icon",
      sidebarShowTrigger: true,
      sidebarShowRail: true,
      sidebarShowSearch: false,
      sidebarShowBrandHeader: false,
      sidebarNavMode: "static",
      sidebarGroups: [],
    },
    slots: {
      ...baseSlots,
      header: createStudioSlotFrame(
        baseSlots.header!.id,
        baseSlots.header!.name,
        { gap: 6, children: [headerRow, searchInput, planBadge] },
      ),
      content: createStudioSlotFrame(
        baseSlots.content!.id,
        baseSlots.content!.name,
        { gap: 8, children: [platformGroup, projectsGroup, statusText] },
      ),
      footer: createStudioSlotFrame(
        baseSlots.footer!.id,
        baseSlots.footer!.name,
        { gap: 6, children: [userRow] },
      ),
    },
  };
}

export function buildFakeDataPatchForNode(
  node: StudioComponentNode,
): Partial<StudioComponentNode> {
  if (node.componentType === "sidebar") {
    return buildSidebarFakeDataPatch(node);
  }

  switch (node.componentType) {
    case "topbar":
      return {
        propMappings: {
          ...(node.propMappings || {}),
          topbarTitle: "Acme Cloud",
          showAuthButtons: true,
          signInText: "Sign In",
          registerText: "Get Started",
          topbarStaticItems: [
            { id: uid("tb"), name: "Overview", link: "/" },
            { id: uid("tb"), name: "Products", link: "/products" },
            { id: uid("tb"), name: "Pricing", link: "/pricing" },
            { id: uid("tb"), name: "Docs", link: "/docs" },
          ],
        },
      };
    case "table":
      return {
        collectionConfig: {
          ...(node.collectionConfig || {}),
          emptyText: "No workspace members found",
          columns: [
            { id: uid("col"), header: "Member", accessorPath: "fullName", cellKind: "text" },
            { id: uid("col"), header: "Email", accessorPath: "email", cellKind: "text" },
            { id: uid("col"), header: "Role", accessorPath: "role", cellKind: "badge" },
            { id: uid("col"), header: "Status", accessorPath: "status", cellKind: "badge" },
          ],
        },
      };
    case "select":
    case "combobox":
    case "radio-group":
    case "toggle-group":
    case "button-group":
      return {
        bindings: {
          ...(node.bindings || {}),
          placeholder: { kind: "static", value: "Select a plan..." },
        },
        collectionConfig: {
          ...(node.collectionConfig || {}),
          optionsMode: "static",
          options: [
            { id: uid("opt"), label: "Starter", value: "starter" },
            { id: uid("opt"), label: "Pro", value: "pro" },
            { id: uid("opt"), label: "Enterprise", value: "enterprise" },
          ],
        },
      };
    case "dropdown-menu":
      return {
        overlayConfig: {
          ...(node.overlayConfig || {}),
          triggerLabel: "Actions",
        },
        collectionConfig: {
          ...(node.collectionConfig || {}),
          optionsMode: "static",
          options: [
            { id: uid("opt"), label: "Edit Item", value: "edit" },
            { id: uid("opt"), label: "Duplicate", value: "duplicate" },
            { id: uid("opt"), label: "Share Link", value: "share" },
            { id: uid("opt"), label: "Delete", value: "delete" },
          ],
        },
      };
    case "breadcrumb":
      return {
        collectionConfig: {
          ...(node.collectionConfig || {}),
          optionsMode: "static",
          options: [
            { id: uid("bc"), label: "Home", value: "/", href: "/" },
            { id: uid("bc"), label: "Projects", value: "/projects", href: "/projects" },
            { id: uid("bc"), label: "Settings", value: "current" },
          ],
        },
      };
    case "tabs":
    case "accordion": {
      const isTabs = node.componentType === "tabs";
      const items = isTabs
        ? [
            { id: "tab-1", label: "Overview", content: "Key metrics and activity summary.", elements: [] },
            { id: "tab-2", label: "Analytics", content: "Traffic, conversion, and retention.", elements: [] },
            { id: "tab-3", label: "Billing", content: "Invoices, plan limits, and payment methods.", elements: [] },
          ]
        : [
            { id: "acc-1", label: "Getting Started", content: "Install dependencies and configure your workspace.", elements: [] },
            { id: "acc-2", label: "Team Permissions", content: "Invite collaborators and assign RBAC roles.", elements: [] },
            { id: "acc-3", label: "API & Webhooks", content: "Generate API keys and inspect webhook logs.", elements: [] },
          ];
      const nextSlots = { ...(node.slots || {}) };
      for (const it of items) {
        if (!nextSlots[it.id]) {
          nextSlots[it.id] = createStudioSlotFrame(`${node.id}-slot-${it.id}`, it.label, { gap: 8 });
        }
      }
      return {
        expandableConfig: {
          ...(node.expandableConfig || {}),
          defaultActiveTabId: items[0]!.id,
          items,
        },
        slots: nextSlots,
      };
    }
    case "card":
    case "form":
      return {
        label: "Monthly Recurring Revenue",
        description: "Updated 5 minutes ago across 142 active workspaces",
        bindings: {
          ...(node.bindings || {}),
          title: { kind: "static", value: "Monthly Recurring Revenue" },
          description: { kind: "static", value: "Updated 5 minutes ago across 142 active workspaces" },
        },
      };
    case "chat":
      return {
        propMappings: {
          ...(node.propMappings || {}),
          chatTitle: "Workspace Copilot",
          chatPlaceholder: "Ask about metrics, deployments, or users...",
          chatEmptyTitle: "Ask anything to get started",
        },
        bindings: {
          ...(node.bindings || {}),
          chatTitle: { kind: "static", value: "Workspace Copilot" },
          chatPlaceholder: { kind: "static", value: "Ask about metrics, deployments, or users..." },
          chatEmptyTitle: { kind: "static", value: "Ask anything to get started" },
        },
      };
    case "avatar":
      return {
        label: "Jordan Davis",
        bindings: {
          ...(node.bindings || {}),
          fallback: { kind: "static", value: "JD" },
        },
      };
    case "alert":
      return {
        label: "Deployment Ready",
        description: "Production build v2.4.1 passed all checks.",
        bindings: {
          ...(node.bindings || {}),
          title: { kind: "static", value: "Deployment Ready" },
          description: { kind: "static", value: "Production build v2.4.1 passed all checks." },
        },
      };
    case "progress":
      return {
        label: "Storage Quota",
        bindings: {
          ...(node.bindings || {}),
          label: { kind: "static", value: "Storage Quota" },
          value: { kind: "static", value: 74 },
          showPercent: { kind: "static", value: true },
        },
      };
    case "input":
    case "textarea":
      return {
        label: node.componentType === "textarea" ? "Project Summary" : "Work Email",
        placeholder: node.componentType === "textarea" ? "Write a concise overview..." : "alex@acme.io",
        bindings: {
          ...(node.bindings || {}),
          label: { kind: "static", value: node.componentType === "textarea" ? "Project Summary" : "Work Email" },
          placeholder: { kind: "static", value: node.componentType === "textarea" ? "Write a concise overview..." : "alex@acme.io" },
        },
      };
    case "button":
      return {
        label: "Save Changes",
        bindings: {
          ...(node.bindings || {}),
          label: { kind: "static", value: "Save Changes" },
        },
      };
    case "badge":
      return {
        label: "Active",
        bindings: {
          ...(node.bindings || {}),
          label: { kind: "static", value: "Active" },
        },
      };
    case "text":
      return {
        label: "Welcome back to your workspace",
        bindings: {
          ...(node.bindings || {}),
          text: { kind: "static", value: "Welcome back to your workspace" },
        },
      };
    case "empty":
      return {
        bindings: {
          ...(node.bindings || {}),
          title: { kind: "static", value: "No deployments yet" },
          description: { kind: "static", value: "Connect a repository and trigger your first build." },
        },
      };
    default:
      return {
        label: `${node.componentType.charAt(0).toUpperCase() + node.componentType.slice(1)} Sample`,
        bindings: {
          ...(node.bindings || {}),
          label: { kind: "static", value: "Sample Label" },
        },
      };
  }
}
