import {
  StudioComponentNode,
  getDefaultUnitForSizingMode,
  normalizeCssLength,
} from "@workspace/canvas";
import { ComponentSharedAttrs, StudioJsxContext } from "../uiContext";

export function renderNavigationComponentJsx(
  item: StudioComponentNode,
  depth: number,
  attrs: ComponentSharedAttrs,
  ctx: StudioJsxContext,
): string | null {
  const { labelText, labelJsx, valExpr, setterVar } = attrs;

  switch (item.componentType) {
    case "link": {
      ctx.nextImports.add('import Link from "next/link";');
      const hrefResolved = ctx.resolveBindingExpr(item, "href");
      const hrefAttr = hrefResolved.isStatic
        ? JSON.stringify(String(hrefResolved.staticValue || item.href || "/"))
        : `String(${hrefResolved.expr} ?? "/")`;
      return `<Link href={${hrefAttr}} className="inline-flex items-center text-sm font-medium text-primary hover:underline">${labelJsx}</Link>`;
    }
    case "topbar": {
      ctx.nextImports.add('import Link from "next/link";');
      ctx.addShadcnImport("@workspace/ui/components/button", ["Button"]);
      const pm = item.propMappings || {};
      const title = ctx.renderTextSlotContent(item, "topbarTitle", pm.topbarTitle || labelText);
      const navItems =
        pm.topbarStaticItems && pm.topbarStaticItems.length > 0
          ? pm.topbarStaticItems
          : [
              { id: "nav-1", name: "Home", link: "/" },
              { id: "nav-2", name: "Features", link: "/features" },
            ];
      const linksJsx = navItems
        .map(
          (n) =>
            `<Link key="${n.id}" href="${n.link || "/"}" className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors">${n.name}</Link>`,
        )
        .join("\n            ");
      const authBtns =
        pm.showAuthButtons ?? true
          ? `<div className="flex items-center gap-2"><Button variant="ghost" size="sm" asChild><Link href="${pm.signInLink || "/login"}">${pm.signInText || "Sign In"}</Link></Button><Button size="sm" asChild><Link href="${pm.registerLink || "/register"}">${pm.registerText || "Register"}</Link></Button></div>`
          : "";
      return `<header className="w-full border-b border-border bg-background/80 backdrop-blur px-6 py-3 flex items-center justify-between gap-4">
          <Link href="/" className="font-bold text-sm tracking-tight">${title}</Link>
          <nav className="flex items-center gap-5">
            ${linksJsx}
          </nav>
          ${authBtns}
        </header>`;
    }
    case "sidebar": {
      ctx.nextImports.add('import Link from "next/link";');
      const pm = item.propMappings || {};
      const title = ctx.renderTextSlotContent(item, "sidebarTitle", pm.sidebarTitle || labelText);
      const subtitle = ctx.renderTextSlotContent(item, "sidebarSubtitle", pm.sidebarSubtitle || "");
      const side = pm.sidebarSide === "right" ? "right" : "left";
      const variant =
        pm.sidebarVariant === "floating" || pm.sidebarVariant === "inset"
          ? pm.sidebarVariant
          : item.variant === "floating" || item.variant === "inset"
            ? item.variant
            : "sidebar";
      const collapsible =
        pm.sidebarCollapsible === "offcanvas" || pm.sidebarCollapsible === "none"
          ? pm.sidebarCollapsible
          : "icon";
      const showSearch = Boolean(pm.sidebarShowSearch);
      const showTrigger = pm.sidebarShowTrigger ?? true;
      const showRail = pm.sidebarShowRail ?? true;

      const sidebarSymbols = [
        "SidebarProvider",
        "Sidebar",
        "SidebarHeader",
        "SidebarContent",
        "SidebarGroup",
        "SidebarGroupLabel",
        "SidebarGroupContent",
        "SidebarMenu",
        "SidebarMenuItem",
        "SidebarMenuButton",
        "SidebarSeparator",
      ];
      if (showSearch) sidebarSymbols.push("SidebarInput");
      if (showTrigger && collapsible !== "none") sidebarSymbols.push("SidebarTrigger");
      if (showRail && collapsible !== "none") sidebarSymbols.push("SidebarRail");

      ctx.lucideImports.add("PanelLeft");

      const hasSlotGroups = Boolean(
        item.slots?.content?.children.some(
          (c) => c.nodeType === "component" && c.componentType === "sidebar-group",
        ),
      );
      const groups =
        pm.sidebarGroups && pm.sidebarGroups.length > 0
          ? pm.sidebarGroups
          : hasSlotGroups || (Array.isArray(pm.sidebarGroups) && pm.sidebarGroups.length === 0)
            ? []
            : [
                {
                  id: "grp-1",
                  label: "Navigation",
                  items: pm.sidebarStaticItems || [
                    { id: "s1", name: "Dashboard", link: "/dashboard", icon: "LayoutDashboard" },
                    { id: "s2", name: "Settings", link: "/settings", icon: "Settings" },
                  ],
                },
              ];

      const headerSlotJsx =
        item.slots?.header && item.slots.header.children.length > 0
          ? ctx.renderSlotChildrenJsx(item, "header", depth + 3)
          : "";
      const contentSlotJsx =
        item.slots?.content && item.slots.content.children.length > 0
          ? ctx.renderSlotChildrenJsx(item, "content", depth + 3)
          : "";
      const footerSlotJsx =
        item.slots?.footer && item.slots.footer.children.length > 0
          ? ctx.renderSlotChildrenJsx(item, "footer", depth + 3)
          : "";

      if (footerSlotJsx) {
        sidebarSymbols.push("SidebarFooter");
      }

      const groupsJsx = groups
        .map((g) => {
          const itemsJsx = (g.items || [])
            .map((it) => {
              const iconSym = it.icon && /^[A-Za-z][A-Za-z0-9]*$/.test(it.icon) ? it.icon : "Folder";
              ctx.lucideImports.add(iconSym);
              if (it.badge) sidebarSymbols.push("SidebarMenuBadge");
              const badgeJsx = it.badge
                ? `<SidebarMenuBadge>${it.badge}</SidebarMenuBadge>`
                : "";
              let subJsx = "";
              if (Array.isArray(it.subItems) && it.subItems.length > 0) {
                sidebarSymbols.push("SidebarMenuSub", "SidebarMenuSubItem", "SidebarMenuSubButton");
                const subItemsStr = it.subItems
                  .map(
                    (sub) =>
                      `<SidebarMenuSubItem key=${JSON.stringify(sub.id)}><SidebarMenuSubButton asChild><Link href=${JSON.stringify(sub.link || "#")}><span>${sub.name}</span></Link></SidebarMenuSubButton></SidebarMenuSubItem>`,
                  )
                  .join("");
                subJsx = `<SidebarMenuSub>${subItemsStr}</SidebarMenuSub>`;
              }
              const activeAttr = it.isActive ? " isActive" : "";
              return `<SidebarMenuItem key=${JSON.stringify(it.id)}><SidebarMenuButton asChild${activeAttr} tooltip=${JSON.stringify(it.name)}><Link href=${JSON.stringify(it.link || "#")}><${iconSym} /><span>${it.name}</span></Link></SidebarMenuButton>${badgeJsx}${subJsx}</SidebarMenuItem>`;
            })
            .join("\n                ");
          return `<SidebarGroup key=${JSON.stringify(g.id)}>
              <SidebarGroupLabel>${g.label || "Navigation"}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  ${itemsJsx}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>`;
        })
        .join("\n            ");

      ctx.addShadcnImport("@workspace/ui/components/sidebar", sidebarSymbols);

      const customWidthVal =
        (item.layout.widthMode === "fixed" ||
          item.layout.widthMode === "viewport" ||
          item.layout.widthMode === "relative") &&
        item.layout.widthValue
          ? normalizeCssLength(
              item.layout.widthValue,
              getDefaultUnitForSizingMode(item.layout.widthMode, "width"),
            ) ?? item.layout.widthValue
          : item.layout.widthMode === "fill"
            ? "100%"
            : null;
      const providerWidthClass = customWidthVal ? "w-full" : "w-auto";
      const providerStyleAttr = customWidthVal
        ? ` style={{ "--sidebar-width": ${JSON.stringify(customWidthVal)} } as React.CSSProperties}`
        : "";

      const showBrandHeader =
        pm.sidebarShowBrandHeader ?? !(item.slots?.header && item.slots.header.children.length > 0);
      const brandHeaderJsx = showBrandHeader
        ? `<div className="flex items-center justify-between gap-2 px-2 py-1">
                <div className="flex items-center gap-2 min-w-0">
                  <PanelLeft className="size-4 shrink-0" />
                  <div className="grid text-left text-xs leading-tight min-w-0 group-data-[collapsible=icon]:hidden">
                    <span className="truncate font-semibold">${title}</span>
                    ${subtitle ? `<span className="truncate text-[10px] text-muted-foreground">${subtitle}</span>` : ""}
                  </div>
                </div>
                ${showTrigger && collapsible !== "none" ? `<SidebarTrigger />` : ""}
              </div>`
        : "";

      return `<SidebarProvider className="min-h-0 h-full ${providerWidthClass}"${providerStyleAttr}>
          <Sidebar side="${side}" variant="${variant}" collapsible="${collapsible}">
            <SidebarHeader>
              ${brandHeaderJsx}
              ${showSearch ? `<SidebarInput placeholder="Search..." />` : ""}
              ${headerSlotJsx}
            </SidebarHeader>
            <SidebarSeparator />
            <SidebarContent>
              ${groupsJsx}
              ${contentSlotJsx ? `<SidebarGroup><SidebarGroupContent>${contentSlotJsx}</SidebarGroupContent></SidebarGroup>` : ""}
            </SidebarContent>
            ${footerSlotJsx ? `<SidebarFooter>\n              ${footerSlotJsx}\n            </SidebarFooter>` : ""}
            ${showRail && collapsible !== "none" ? `<SidebarRail />` : ""}
          </Sidebar>
        </SidebarProvider>`;
    }
    case "sidebar-group": {
      const pm = item.propMappings || {};
      let headerJsx = "";
      if (item.slots?.header) {
        const hdrChildren = item.slots.header.children;
        if (
          hdrChildren.length === 1 &&
          hdrChildren[0]?.nodeType === "component" &&
          hdrChildren[0].componentType === "text"
        ) {
          const hdrText = hdrChildren[0];
          const hdrContent = ctx.renderTextSlotContent(
            hdrText,
            "text",
            hdrText.label || hdrText.name || "Group",
          );
          headerJsx = hdrContent ? `<SidebarGroupLabel>${hdrContent}</SidebarGroupLabel>` : "";
        } else if (hdrChildren.length > 0) {
          headerJsx = `<SidebarGroupLabel>${ctx.renderSlotChildrenJsx(item, "header", depth + 2)}</SidebarGroupLabel>`;
        }
      } else {
        const groupLabel = ctx.renderTextSlotContent(
          item,
          "sidebarGroupLabel",
          pm.sidebarGroupLabel || labelText || "Group",
        );
        headerJsx = groupLabel ? `<SidebarGroupLabel>${groupLabel}</SidebarGroupLabel>` : "";
      }
      const contentSlotJsx =
        item.slots?.content && item.slots.content.children.length > 0
          ? ctx.renderSlotChildrenJsx(item, "content", depth + 2)
          : "";
      const symbols = ["SidebarGroup", "SidebarGroupContent"];
      if (headerJsx) symbols.push("SidebarGroupLabel");
      ctx.addShadcnImport("@workspace/ui/components/sidebar", symbols);
      return `<SidebarGroup>
          ${headerJsx}
          <SidebarGroupContent>
            ${contentSlotJsx}
          </SidebarGroupContent>
        </SidebarGroup>`;
    }
    case "sidebar-item": {
      const pm = item.propMappings || {};
      const itemLabel = ctx.renderTextSlotContent(item, "label", labelText || "Menu Item");
      const itemLink = pm.sidebarItemLink || item.href || "#";
      const iconSym =
        pm.sidebarItemIcon && /^[A-Za-z][A-Za-z0-9]*$/.test(pm.sidebarItemIcon)
          ? pm.sidebarItemIcon
          : "FileText";
      ctx.lucideImports.add(iconSym);
      const itemBadge = pm.sidebarItemBadge || "";
      const isActive = Boolean(pm.sidebarItemActive);
      const symbols = ["SidebarMenu", "SidebarMenuItem", "SidebarMenuButton"];
      if (itemBadge) symbols.push("SidebarMenuBadge");
      ctx.addShadcnImport("@workspace/ui/components/sidebar", symbols);
      const hasHref = Boolean(itemLink && itemLink !== "#");
      if (hasHref) ctx.nextImports.add('import Link from "next/link";');
      const activeAttr = isActive ? " isActive" : "";
      const badgeJsx = itemBadge ? `<SidebarMenuBadge>${itemBadge}</SidebarMenuBadge>` : "";
      const buttonInner = hasHref
        ? `<SidebarMenuButton asChild${activeAttr} tooltip=${JSON.stringify(labelText)}><Link href=${JSON.stringify(itemLink)}><${iconSym} /><span>${itemLabel}</span></Link></SidebarMenuButton>`
        : `<SidebarMenuButton${activeAttr} tooltip=${JSON.stringify(labelText)}><${iconSym} /><span>${itemLabel}</span></SidebarMenuButton>`;
      return `<SidebarMenu><SidebarMenuItem>${buttonInner}${badgeJsx}</SidebarMenuItem></SidebarMenu>`;
    }
    case "sidebar-trigger": {
      ctx.addShadcnImport("@workspace/ui/components/sidebar", ["SidebarTrigger"]);
      return `<SidebarTrigger />`;
    }
    case "breadcrumb": {
      ctx.addShadcnImport("@workspace/ui/components/breadcrumb", [
        "Breadcrumb",
        "BreadcrumbItem",
        "BreadcrumbLink",
        "BreadcrumbList",
        "BreadcrumbPage",
        "BreadcrumbSeparator",
      ]);
      const opts = item.collectionConfig?.options || [
        { id: "bc-1", label: "Home", value: "/", href: "/" },
        { id: "bc-2", label: "Current", value: "current" },
      ];
      const itemsJsx = opts
        .map((o, idx) => {
          const isLast = idx === opts.length - 1;
          const inner = isLast
            ? `<BreadcrumbPage>${o.label}</BreadcrumbPage>`
            : `<BreadcrumbLink href=${JSON.stringify(o.href || o.value || "/")}>${o.label}</BreadcrumbLink>`;
          return `<BreadcrumbItem key=${JSON.stringify(o.id)}>${inner}</BreadcrumbItem>${!isLast ? "<BreadcrumbSeparator />" : ""}`;
        })
        .join("");
      return `<Breadcrumb><BreadcrumbList>${itemsJsx}</BreadcrumbList></Breadcrumb>`;
    }
    case "pagination": {
      ctx.addShadcnImport("@workspace/ui/components/pagination", [
        "Pagination",
        "PaginationContent",
        "PaginationItem",
        "PaginationLink",
        "PaginationNext",
        "PaginationPrevious",
      ]);
      const pageRes = ctx.resolveBindingExpr(item, "page");
      const pageExpr = pageRes.expr || valExpr || "1";
      const pageSetter = pageRes.setter || setterVar;
      const onPrev = pageSetter
        ? ` onClick={() => ${pageSetter}(Math.max(1, Number(${pageExpr}) - 1))}`
        : "";
      const onNext = pageSetter
        ? ` onClick={() => ${pageSetter}(Number(${pageExpr}) + 1)}`
        : "";
      return `<Pagination><PaginationContent><PaginationItem><PaginationPrevious${onPrev} /></PaginationItem><PaginationItem><PaginationLink isActive>{String(${pageExpr} ?? 1)}</PaginationLink></PaginationItem><PaginationItem><PaginationNext${onNext} /></PaginationItem></PaginationContent></Pagination>`;
    }
    default:
      return null;
  }
}
