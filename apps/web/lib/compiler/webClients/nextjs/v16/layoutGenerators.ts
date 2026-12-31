import { PageInfo, LinkedRealtimeConnectionInfo } from "./types";
import {
  AUTH_FRAMEWORK_BETTER_AUTH,
  DEFAULT_AUTH_FRAMEWORK,
  resolveThemeTokens,
} from "@workspace/canvas";
import {
  CompiledFile,
  BackendNode,
  BackendEdge,
  WebAppZone,
  ServerGuardConfig,
  PageSection,
  UIEventItem,
  ConditionNode,
  Endpoint,
  SidebarGroupConfig,
  ThemeDesignTokens,
} from "@workspace/canvas/types";
import { labelToSlug, slugToComponentName } from "./slugUtils";
import { generateLayoutEventsDrawer } from "./page-generators";
import { generateEventComponent } from "./eventGenerators";
import { enrichActionStepsWithTransformerSchemas } from "./event-generators";
import { resolveLinkedEndpoint, resolveActionStepEndpointLink } from "./endpointResolver";
import { compileStudioTreeToFiles } from "./studioTreeCompiler";

export function generateRootLayout(
  projectName: string,
  pagesNavLinks?: string,
  showNav: boolean = false,
  hasProviders: boolean = false,
  hasEventsDrawer: boolean = false,
  studioShellName?: string,
  themeTokens?: ThemeDesignTokens,
): string {
  const navBar = !studioShellName && showNav && pagesNavLinks && pagesNavLinks.trim().length > 0
    ? `\n        <nav className="border-b border-border bg-background/80 backdrop-blur sticky top-0 z-50 px-6 py-3">
          <div className="max-w-5xl mx-auto flex items-center justify-between">
            <Link href="/" className="font-bold text-foreground flex items-center gap-2 text-sm hover:opacity-90 transition-opacity">
              <span>${projectName}</span>
            </Link>
            <div className="flex items-center gap-4 text-xs text-muted-foreground">
              ${pagesNavLinks}
            </div>
          </div>
        </nav>`
    : "";

  const resolvedTheme = resolveThemeTokens(themeTokens);
  const darkModeDefault = resolvedTheme.darkModeDefault;
  const useSansFont = Boolean(themeTokens?.fontSans && resolvedTheme.fontSans.nextFontName);
  const useMonoFont = Boolean(themeTokens?.fontMono && resolvedTheme.fontMono.nextFontName);
  const fontImports: string[] = [];
  const fontSetupLines: string[] = [];
  const fontVarClasses: string[] = [];

  if (useSansFont && resolvedTheme.fontSans.nextFontName) {
    fontImports.push(resolvedTheme.fontSans.nextFontName);
    const weightsArg = resolvedTheme.fontSans.weights
      ? `, weight: ${JSON.stringify(resolvedTheme.fontSans.weights)}`
      : "";
    fontSetupLines.push(
      `const fontSans = ${resolvedTheme.fontSans.nextFontName}({ subsets: ["latin"], variable: "--font-sans"${weightsArg} });`,
    );
    fontVarClasses.push("${fontSans.variable}");
  }
  if (useMonoFont && resolvedTheme.fontMono.nextFontName) {
    if (!fontImports.includes(resolvedTheme.fontMono.nextFontName)) {
      fontImports.push(resolvedTheme.fontMono.nextFontName);
    }
    const weightsArg = resolvedTheme.fontMono.weights
      ? `, weight: ${JSON.stringify(resolvedTheme.fontMono.weights)}`
      : "";
    fontSetupLines.push(
      `const fontMono = ${resolvedTheme.fontMono.nextFontName}({ subsets: ["latin"], variable: "--font-mono"${weightsArg} });`,
    );
    fontVarClasses.push("${fontMono.variable}");
  }

  const googleFontImportLine =
    fontImports.length > 0
      ? `\nimport { ${fontImports.join(", ")} } from "next/font/google";`
      : "";
  const fontSetupBlock =
    fontSetupLines.length > 0 ? `\n${fontSetupLines.join("\n")}\n` : "";

  const htmlClassTokens: string[] = [];
  if (darkModeDefault) {
    htmlClassTokens.push("dark");
  }
  const htmlClassAttr =
    fontVarClasses.length > 0
      ? ` className={\`${[...htmlClassTokens, ...fontVarClasses].join(" ")}\`}`
      : htmlClassTokens.length > 0
        ? ` className="${htmlClassTokens.join(" ")}"`
        : "";

  const providersImport = hasProviders ? `\nimport { AppProviders } from "./providers";` : "";
  const drawerImport = hasEventsDrawer ? `\nimport { LayoutEventsDrawer } from "./_components/LayoutEventsDrawer";` : "";
  const studioShellImport = studioShellName ? `\nimport { ${studioShellName} } from "./_components/${studioShellName}";` : "";
  const innerChildren = studioShellName
    ? `<${studioShellName}>{children}</${studioShellName}>`
    : `{children}`;
  const childrenJsx = hasProviders
    ? `<AppProviders>${innerChildren}</AppProviders>`
    : innerChildren;

  return `import type { Metadata } from "next";${googleFontImportLine}${!studioShellName && showNav && pagesNavLinks ? `\nimport Link from "next/link";` : ""}${providersImport}${drawerImport}${studioShellImport}
import "./globals.css";
${fontSetupBlock}
export const metadata: Metadata = {
  title: "${projectName}",
  description: "${projectName} generated with Dezign2App",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en"${htmlClassAttr} suppressHydrationWarning>
      <body className="bg-background text-foreground min-h-screen antialiased flex flex-col font-sans">${navBar}
        <div className="flex-1 flex flex-col min-h-0">
          ${childrenJsx}
        </div>${hasEventsDrawer ? `\n        <LayoutEventsDrawer />` : ""}
      </body>
    </html>
  );
}
`;
}

export interface NextjsServerGuardOptions {
  allowedUserRoles?: string[];
  excludedUserRoles?: string[];
  allowedOrgRoles?: string[];
  excludedOrgRoles?: string[];
  requiredPlans?: string[];
  failRedirect: string;
  roleRedirect?: string;
  planRedirect?: string;
}

/**
 * Shared Tier 2 server-side authorization block used in both protected section layouts
 * and individual protected Server Component pages so soft client navigations and direct RSC
 * requests cannot bypass authorization.
 */
export function buildNextjsServerGuardBlock({
  allowedUserRoles = [],
  excludedUserRoles = [],
  allowedOrgRoles = [],
  excludedOrgRoles = [],
  requiredPlans = [],
  failRedirect,
  roleRedirect = failRedirect,
  planRedirect = failRedirect,
}: NextjsServerGuardOptions): string {
  const uniqueAllowedUserRoles = Array.from(new Set(allowedUserRoles));
  const uniqueExcludedUserRoles = Array.from(new Set(excludedUserRoles));
  const uniqueAllowedOrgRoles = Array.from(new Set(allowedOrgRoles));
  const uniqueExcludedOrgRoles = Array.from(new Set(excludedOrgRoles));
  const uniqueRequiredPlans = Array.from(new Set(requiredPlans));

  const guardStatements: string[] = [
    `    const { requireSession } = await import("@/lib/auth/require-session");`,
    uniqueExcludedUserRoles.length > 0
      ? `    const session = await requireSession("${failRedirect}");`
      : `    await requireSession("${failRedirect}");`,
  ];

  if (uniqueAllowedUserRoles.length > 0) {
    guardStatements.push(
      `    const { requireRole } = await import("@/lib/auth/require-role");`,
      `    await requireRole(${JSON.stringify(uniqueAllowedUserRoles)}, "${roleRedirect}");`,
    );
  }
  if (uniqueExcludedUserRoles.length > 0) {
    guardStatements.push(
      `    const { redirect } = await import("next/navigation");`,
      `    const currentUserRole = "role" in session.user && typeof session.user.role === "string" ? session.user.role : "user";`,
      `    if (${JSON.stringify(uniqueExcludedUserRoles)}.includes(currentUserRole)) redirect("${roleRedirect}");`,
    );
  }
  if (uniqueAllowedOrgRoles.length > 0) {
    guardStatements.push(
      `    const { requireOrgRole } = await import("@/lib/auth/require-org-role");`,
      `    await requireOrgRole(${JSON.stringify(uniqueAllowedOrgRoles)}, "${roleRedirect}");`,
    );
  }
  if (uniqueExcludedOrgRoles.length > 0) {
    guardStatements.push(
      `    const { getActiveOrgRole } = await import("@/lib/auth/require-org-role");`,
      `    const { redirect } = await import("next/navigation");`,
      `    const currentOrgRole = await getActiveOrgRole();`,
      `    if (currentOrgRole && ${JSON.stringify(uniqueExcludedOrgRoles)}.includes(currentOrgRole)) redirect("${roleRedirect}");`,
    );
  }
  if (uniqueRequiredPlans.length > 0) {
    guardStatements.push(
      `    const { requirePlan } = await import("@/lib/auth/require-plan");`,
      `    await requirePlan(${JSON.stringify(uniqueRequiredPlans)}, "${planRedirect}");`,
    );
  }

  return `  try {
${guardStatements.join("\n")}
  } catch (err) {
    if (
      Boolean(err) &&
      typeof err === "object" &&
      err !== null &&
      "digest" in err &&
      String(err.digest).startsWith("NEXT_REDIRECT")
    ) {
      throw err;
    }
    const { redirect } = await import("next/navigation");
    redirect("${failRedirect}");
  }`;
}

/**
 * Resolves static sidebar item href by substituting dynamic path parameters
 * (e.g. /chat/[id] -> /chat/new) and appending configured query parameters (e.g. ?tab=chat).
 */
export function resolveSidebarItemHref(sItem: {
  link?: string;
  pathParams?: Array<{ name: string; value: string; mode?: string; storeVar?: string; sourceParamName?: string }>;
  queryParams?: Array<{ key: string; value: string; mode?: string; storeVar?: string; sourceParamName?: string }>;
}): string {
  let link = sItem.link || "#";
  if (link === "#") return link;

  // Substitute configured path parameters
  if (sItem.pathParams && sItem.pathParams.length > 0) {
    for (const p of sItem.pathParams) {
      if (p.name) {
        let replacement = p.value;
        if (!replacement) {
          if (p.mode === "store_var" && p.storeVar) {
            replacement = p.storeVar;
          } else if (p.mode === "route_param") {
            replacement = p.sourceParamName || p.name;
          } else if (p.mode === "query_param") {
            replacement = p.sourceParamName || p.name;
          } else {
            replacement = p.name;
          }
        }
        link = link.replace(new RegExp(`\\[${p.name}\\]`, "g"), encodeURIComponent(replacement));
      }
    }
  }

  // Any remaining unconfigured [param] becomes safe param name
  link = link.replace(/\[([^\]]+)\]/g, "$1");

  // Append query parameters
  if (sItem.queryParams && sItem.queryParams.length > 0) {
    const validParams = sItem.queryParams.filter((q) => q.key && q.key.trim().length > 0);
    if (validParams.length > 0) {
      const queryString = validParams
        .map((q) => {
          let val = q.value;
          if (!val) {
            if (q.mode === "store_var" && q.storeVar) val = q.storeVar;
            else if (q.mode === "route_param") val = q.sourceParamName || q.key;
            else if (q.mode === "query_param") val = q.sourceParamName || q.key;
            else val = "";
          }
          return `${encodeURIComponent(q.key)}=${encodeURIComponent(val)}`;
        })
        .join("&");
      link += (link.includes("?") ? "&" : "?") + queryString;
    }
  }

  return link;
}

export interface ZoneProviderEntry {
  zoneId?: string;
  providerSymbol: string;
  importPath: string;
}

function generateZoneProvidersFile(
  folderPath: string,
  providers: ZoneProviderEntry[],
): CompiledFile {
  const imports = providers
    .map((p) => `import { ${p.providerSymbol} } from "${p.importPath}";`)
    .join("\n");
  let wrapped = "{children}";
  for (let i = providers.length - 1; i >= 0; i--) {
    const p = providers[i]!;
    wrapped = `<${p.providerSymbol}>${wrapped}</${p.providerSymbol}>`;
  }
  return {
    filename: `app/${folderPath}/_components/ZoneProviders.tsx`,
    language: "typescript",
    content: `"use client";

import React from "react";
${imports}

export function ZoneProviders({ children }: { children: React.ReactNode }) {
  return ${wrapped};
}
`,
  };
}

export function generateSectionLayout(
  groupName: string,
  isAuthConnected: boolean = true,
  layoutDescription?: string,
  zone?: WebAppZone,
  layoutNode?: BackendNode,
  authNode?: BackendNode,
  hasEventsDrawer: boolean = false,
  allNodes: BackendNode[] = [],
  studioShellName?: string,
  hasZoneProviders: boolean = false,
): string {
  const isPublic = groupName === "public";
  const componentName = slugToComponentName(groupName).replace(/Page$/, "") + "Layout";
  const descriptionDoc = layoutDescription
    ? `\n/**\n * Layout Specification:\n * ${layoutDescription.replace(/\n/g, "\n * ")}\n */`
    : "";

  const sections: PageSection[] = layoutNode?.data?.sections ?? [];
  const nonChildrenSections = sections.filter(
    (s: PageSection) => !s.name?.toLowerCase().includes("children"),
  );

  const sidebarSection = sections.find((s: PageSection) =>
    (s.componentBindings || []).some((cb) => cb.componentType === "sidebar"),
  );
  const sidebarComp = sidebarSection?.componentBindings?.find(
    (cb) => cb.componentType === "sidebar",
  );

  const topbarSection = sections.find((s: PageSection) =>
    (s.componentBindings || []).some(
      (cb) =>
        cb.componentType === "topbar" ||
        cb.name?.toLowerCase().includes("topbar") ||
        cb.label?.toLowerCase().includes("topbar"),
    ),
  );
  const topbarComp = topbarSection?.componentBindings?.find(
    (cb) =>
      cb.componentType === "topbar" ||
      cb.name?.toLowerCase().includes("topbar") ||
      cb.label?.toLowerCase().includes("topbar"),
  );

  const topbarSticky = topbarComp?.propMappings?.topbarSticky ?? true;
  const topbarTitle =
    topbarComp?.propMappings?.topbarTitle ||
    slugToComponentName(groupName).replace(/Page$/, "") ||
    "Dezign App";
  const showAuthButtons = topbarComp?.propMappings?.showAuthButtons ?? true;
  const signInText = topbarComp?.propMappings?.signInText || "Sign In";
  const signInLink = topbarComp?.propMappings?.signInLink || "/login";
  const registerText = topbarComp?.propMappings?.registerText || "Register";
  const registerLink = topbarComp?.propMappings?.registerLink || "/register";

  const topbarStaticItems =
    topbarComp?.propMappings?.topbarStaticItems &&
    topbarComp.propMappings.topbarStaticItems.length > 0
      ? topbarComp.propMappings.topbarStaticItems
      : topbarComp?.propMappings?.sidebarStaticItems &&
        topbarComp.propMappings.sidebarStaticItems.length > 0
      ? topbarComp.propMappings.sidebarStaticItems
      : [
          { id: "nav-1", name: "Home", link: "/" },
          { id: "nav-2", name: "Features", link: "/features" },
          { id: "nav-3", name: "Pricing", link: "/pricing" },
          { id: "nav-4", name: "About", link: "/about" },
        ];

  const topbarItemsJsx = topbarStaticItems
    .map((sItem) => {
      const resolvedHref = resolveSidebarItemHref(sItem);
      return `          <Link
            key="${sItem.id}"
            href="${resolvedHref}"
            className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            ${sItem.name}
          </Link>`;
    })
    .join("\n");

  const authButtonsJsx = showAuthButtons
    ? `          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" asChild className="text-xs h-8">
              <Link href="${signInLink}">${signInText}</Link>
            </Button>
            <Button size="sm" asChild className="text-xs h-8">
              <Link href="${registerLink}">${registerText}</Link>
            </Button>
          </div>`
    : "";

  const topbarImports = `import Link from "next/link";
import { Button } from "@workspace/ui/components/button";
import { Layers } from "lucide-react";`;

  const sidebarCollapsible = sidebarComp?.propMappings?.sidebarCollapsible || "icon";
  const sidebarVariant = sidebarComp?.propMappings?.sidebarVariant || "sidebar";
  const sidebarTitle =
    sidebarComp?.propMappings?.sidebarTitle ||
    slugToComponentName(groupName).replace(/Page$/, "") ||
    "App Navigation";

  const staticItems =
    sidebarComp?.propMappings?.sidebarStaticItems &&
    sidebarComp.propMappings.sidebarStaticItems.length > 0
      ? sidebarComp.propMappings.sidebarStaticItems
      : [
          { id: "nav-1", name: "Dashboard", link: "/dashboard" },
          { id: "nav-2", name: "Settings", link: "/settings" },
        ];

  const navIconNames = ["LayoutDashboard", "BarChart2", "Folder", "Settings"];

  const sidebarGroups = sidebarComp?.propMappings?.sidebarGroups;
  const hasSidebarGroups = Boolean(sidebarGroups && sidebarGroups.length > 0);

  const hasSidebarActions =
    staticItems.some(
      (sItem) => sItem.itemType === "action" || Boolean(sItem.actionId || sItem.actionName),
    ) ||
    Boolean(
      sidebarGroups?.some((grp) =>
        grp.items?.some(
          (sItem) => sItem.itemType === "action" || Boolean(sItem.actionId || sItem.actionName),
        ),
      ),
    );

  const staticItemsJsx = staticItems
    .map((sItem, sIdx) => {
      const IconComp = navIconNames[sIdx % navIconNames.length];
      const isActionButton = sItem.itemType === "action" || Boolean(sItem.actionId || sItem.actionName);
      const actionEventType = "triggerEvent" in sItem && typeof sItem.triggerEvent === "string" ? sItem.triggerEvent : "click";
      if (isActionButton) {
        return `                      <SidebarMenuItem key="${sItem.id}">
                        <SidebarActionButton actionName="${sItem.actionName || sItem.name}" actionId="${sItem.actionId || ""}" eventType="${actionEventType}" tooltip="${sItem.name}" className="transition-all duration-150 ease-in-out cursor-pointer hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                          <${IconComp} className="size-3.5 shrink-0 mr-2 inline-block transition-transform duration-150 group-hover/menu-item:scale-105" />
                          <span>${sItem.name}</span>
                        </SidebarActionButton>
                      </SidebarMenuItem>`;
      }
      const resolvedHref = resolveSidebarItemHref(sItem);
      return `                      <SidebarMenuItem key="${sItem.id}">
                        <SidebarMenuButton asChild tooltip="${sItem.name}" className="transition-all duration-150 ease-in-out cursor-pointer hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                          <Link href="${resolvedHref}" className="text-xs">
                            <${IconComp} className="size-3.5 shrink-0 mr-2 inline-block transition-transform duration-150 group-hover/menu-item:scale-105" />
                            <span>${sItem.name}</span>
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>`;
    })
    .join("\n");

  const hasDynamicSidebarGroups =
    Boolean(sidebarGroups?.some((grp) => grp.mode === "dynamic")) ||
    sidebarComp?.propMappings?.sidebarNavMode === "dynamic";

  let sidebarGroupsContentJsx = "";
  if (hasSidebarGroups) {
    sidebarGroupsContentJsx = sidebarGroups!
      .map((grp, gIdx) => {
        const groupLabel = grp.label || `Section ${gIdx + 1}`;
        if (grp.mode === "dynamic") {
          const dynVar = grp.navBinding || "";
          const storeName = grp.navStoreName || "AppStore";
          const labelField = grp.labelField || "title";
          const labelMode = grp.labelMode || "field";
          const linkPattern = grp.linkPattern || "";
          const linkMode = grp.linkMode || (linkPattern.includes("${") || linkPattern.includes("/") ? "inline" : "field");
          const keyField = grp.keyField || "id";
          const keyMode = grp.keyMode || "field";
          return `            <SidebarDynamicGroup
              key="${grp.id || gIdx}"
              label="${groupLabel}"
              storeVar="${dynVar}"
              storeName="${storeName}"
              labelField="${labelField}"
              labelMode="${labelMode}"
              linkPattern="${linkPattern}"
              linkMode="${linkMode}"
              keyField="${keyField}"
              keyMode="${keyMode}"
            />`;
        }

        const grpItems =
          grp.items && grp.items.length > 0
            ? grp.items
            : [
                { id: `nav-${gIdx}-1`, name: `${groupLabel} Item 1`, link: "#" },
              ];

        const groupItemsJsx = grpItems
          .map((sItem, sIdx) => {
            const IconComp = navIconNames[(gIdx * 2 + sIdx) % navIconNames.length];
            const isActionButton = sItem.itemType === "action" || Boolean(sItem.actionId || sItem.actionName);
            const actionEventType = "triggerEvent" in sItem && typeof sItem.triggerEvent === "string" ? sItem.triggerEvent : "click";
            if (isActionButton) {
              return `                      <SidebarMenuItem key="${sItem.id}">
                        <SidebarActionButton actionName="${sItem.actionName || sItem.name}" actionId="${sItem.actionId || ""}" eventType="${actionEventType}" tooltip="${sItem.name}" className="transition-all duration-150 ease-in-out cursor-pointer hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                          <${IconComp} className="size-3.5 shrink-0 mr-2 inline-block transition-transform duration-150 group-hover/menu-item:scale-105" />
                          <span>${sItem.name}</span>
                        </SidebarActionButton>
                      </SidebarMenuItem>`;
            }
            const resolvedHref = resolveSidebarItemHref(sItem);
            return `                      <SidebarMenuItem key="${sItem.id}">
                        <SidebarMenuButton asChild tooltip="${sItem.name}" className="transition-all duration-150 ease-in-out cursor-pointer hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                          <Link href="${resolvedHref}" className="text-xs">
                            <${IconComp} className="size-3.5 shrink-0 mr-2 inline-block transition-transform duration-150 group-hover/menu-item:scale-105" />
                            <span>${sItem.name}</span>
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>`;
          })
          .join("\n");

        return `            <SidebarGroup key="${grp.id || gIdx}">
              <SidebarGroupLabel className="text-[10px]">${groupLabel}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
${groupItemsJsx}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>`;
      })
      .join("\n");
  } else if (sidebarComp?.propMappings?.sidebarNavMode === "dynamic") {
    const dynVar = sidebarComp.propMappings.sidebarNavBinding || "items";
    const storeName = sidebarComp.propMappings.sidebarNavStoreName || "AppStore";
    sidebarGroupsContentJsx = `            <SidebarDynamicGroup
              label="Navigation"
              storeVar="${dynVar}"
              storeName="${storeName}"
            />`;
  } else {
    sidebarGroupsContentJsx = `            <SidebarGroup>
              <SidebarGroupLabel className="text-[10px]">Navigation</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
${staticItemsJsx}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>`;
  }

  const sidebarImports = `import Link from "next/link";
import {
  SidebarProvider,
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarTrigger,
  SidebarRail,
} from "@workspace/ui/components/sidebar";
import { PanelLeft, LayoutDashboard, BarChart2, Folder, Settings } from "lucide-react";`;

  let headerImports = "";
  if (studioShellName) {
    headerImports = `import { ${studioShellName} } from "./_components/${studioShellName}";\n${hasEventsDrawer ? `import { LayoutEventsDrawer } from "./_components/LayoutEventsDrawer";\n` : ""}`;
  } else {
    if (sidebarComp && topbarComp) {
      headerImports = `${sidebarImports}\nimport { Button } from "@workspace/ui/components/button";\nimport { Layers } from "lucide-react";\n`;
    } else if (sidebarComp) {
      headerImports = `${sidebarImports}\n`;
    } else if (topbarComp) {
      headerImports = `${topbarImports}\n`;
    }

    if (hasSidebarActions) {
      headerImports = `${headerImports}import { SidebarActionButton } from "./_components/SidebarActionButton";\n`;
    }

    if (hasDynamicSidebarGroups) {
      headerImports = `${headerImports}import { SidebarDynamicGroup } from "./_components/SidebarDynamicGroup";\n`;
    }

    if (hasEventsDrawer) {
      headerImports = `${headerImports}import { LayoutEventsDrawer } from "./_components/LayoutEventsDrawer";\n`;
    }
  }

  const sidebarTopBarJsx = topbarComp
    ? `          <header className="${topbarSticky ? "sticky top-0 z-50 " : ""}w-full border-b border-border bg-background/80 backdrop-blur px-6 py-3 flex items-center justify-between gap-4">
            <Link href="/" className="flex items-center gap-2 font-bold text-sm tracking-tight text-foreground hover:opacity-90 transition-opacity">
              <Layers className="size-4 text-primary" />
              <span>${topbarTitle}</span>
            </Link>
            <nav className="flex items-center gap-6">
${topbarItemsJsx}
            </nav>
${authButtonsJsx}
          </header>\n`
    : "";

  const sectionsJsx = nonChildrenSections.length > 0
    ? nonChildrenSections
        .map((sec: PageSection) => {
          const actionButtons = (sec.actions || [])
            .map(
              (act: UIEventItem) =>
                `          <button type="button" className="px-3 py-1.5 rounded-md text-xs bg-primary text-primary-foreground font-medium hover:opacity-90 transition-opacity cursor-pointer">${act.name || "Action"}</button>`,
            )
            .join("\n");
          return `      <header className="border-b border-border bg-card/60 backdrop-blur px-6 py-3 flex items-center justify-between">
        <span className="text-sm font-semibold text-foreground">${sec.name}</span>
        ${actionButtons ? `<div className="flex items-center gap-2">\n${actionButtons}\n        </div>` : ""}
      </header>`;
        })
        .join("\n")
    : "";

  const layoutBodyJsx = studioShellName
    ? `    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <${studioShellName}>{children}</${studioShellName}>${hasEventsDrawer ? `\n      <LayoutEventsDrawer />` : ""}
    </div>`
    : sidebarComp
    ? `    <SidebarProvider className="min-h-screen">
      <div className="flex min-h-screen w-full bg-background text-foreground">
        <Sidebar collapsible="${sidebarCollapsible}" variant="${sidebarVariant}">
          <SidebarHeader className="border-b border-sidebar-border px-3 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <PanelLeft className="size-4 text-primary shrink-0" />
              <span className="text-sm font-semibold truncate group-data-[collapsible=icon]:hidden text-sidebar-foreground">
                ${sidebarTitle}
              </span>
            </div>
          </SidebarHeader>
          <SidebarContent>
${sidebarGroupsContentJsx}
          </SidebarContent>
          <SidebarTrigger className="absolute -right-3.5 top-3.5 z-20 h-6 w-6 rounded-full border border-sidebar-border bg-background shadow-xs hover:bg-sidebar-accent hover:text-sidebar-accent-foreground flex items-center justify-center text-sidebar-foreground cursor-pointer transition-all duration-200 group-data-[side=right]:-left-3.5 group-data-[side=right]:right-auto hover:scale-105" />
          <SidebarRail />
        </Sidebar>
        <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
${sidebarTopBarJsx}          <main className="flex-1 min-w-0 flex flex-col min-h-0 overflow-auto">
            {children}
          </main>${hasEventsDrawer ? `\n          <LayoutEventsDrawer />` : ""}
        </div>
      </div>
    </SidebarProvider>`
    : topbarComp
    ? `    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <header className="${topbarSticky ? "sticky top-0 z-50 " : ""}w-full border-b border-border bg-background/80 backdrop-blur px-6 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2 font-bold text-sm tracking-tight text-foreground hover:opacity-90 transition-opacity">
            <Layers className="size-4 text-primary" />
            <span>${topbarTitle}</span>
          </Link>
          <nav className="flex items-center gap-6">
${topbarItemsJsx}
          </nav>
${authButtonsJsx}
        </div>
      </header>
      <main className="flex-1 flex flex-col min-h-0">
        {children}
      </main>${hasEventsDrawer ? `\n      <LayoutEventsDrawer />` : ""}
    </div>`
    : `    <div className="min-h-screen flex flex-col bg-background text-foreground">
${sectionsJsx ? `${sectionsJsx}\n` : ""}      <div className="flex-1 flex flex-col min-h-0">{children}</div>${hasEventsDrawer ? `\n      <LayoutEventsDrawer />` : ""}
    </div>`;

  const isBetterAuth =
    (authNode?.data?.framework || DEFAULT_AUTH_FRAMEWORK) === AUTH_FRAMEWORK_BETTER_AUTH;

  const zoneProvidersImportLine = hasZoneProviders
    ? `import { ZoneProviders } from "./_components/ZoneProviders";\n`
    : "";
  const wrappedLayoutBodyJsx = hasZoneProviders
    ? `    <ZoneProviders>\n${layoutBodyJsx}\n    </ZoneProviders>`
    : layoutBodyJsx;

  if (isPublic || !isAuthConnected || !isBetterAuth) {
    return `import React from "react";
${zoneProvidersImportLine}${headerImports}${descriptionDoc}
export default function ${componentName}({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
${wrappedLayoutBodyJsx}
  );
}
`;
  }

  const authRedirects = authNode?.data?.redirects;
  const defaultSignIn = authRedirects?.signInPageUrl || "/login";
  const defaultUnauthorized = authRedirects?.unauthorizedUrl || "/unauthorized";
  const defaultPricing = authRedirects?.pricingUrl || "/pricing";

  // Collect role, orgRole, and plan conditions from zone rules for Tier 2 layout enforcement
  const condNode = zone?.rule?.conditions;
  const allowedUserRoles: string[] = [];
  const excludedUserRoles: string[] = [];
  const allowedOrgRoles: string[] = [];
  const excludedOrgRoles: string[] = [];
  let hasRoleCond = false;
  let hasPlanCond = false;
  const checkCond = (c?: ConditionNode) => {
    if (!c) return;
    if (c.kind === "leaf" && c.condition) {
      const cond = c.condition;
      if (cond.type === "orgRole") {
        hasRoleCond = true;
        if (Array.isArray(cond.values) && cond.values.length > 0) {
          if (cond.op === "notIn") {
            excludedOrgRoles.push(...cond.values);
          } else {
            allowedOrgRoles.push(...cond.values);
          }
        }
      } else if (cond.type === "customClaim" && cond.key === "role") {
        hasRoleCond = true;
        const vals =
          Array.isArray(cond.values) && cond.values.length > 0
            ? cond.values
            : typeof cond.value === "string" && cond.value.trim()
            ? [cond.value.trim()]
            : [];
        if (vals.length > 0) {
          if (cond.op === "notIn" || cond.op === "neq") {
            excludedUserRoles.push(...vals);
          } else if (cond.op === "in" || cond.op === "eq") {
            allowedUserRoles.push(...vals);
          }
        }
      }
      if (cond.type === "plan" || cond.type === "subscriptionStatus") hasPlanCond = true;
    } else if (c.kind === "group" && Array.isArray(c.children)) {
      c.children.forEach(checkCond);
    }
  };
  checkCond(condNode);

  const roleRedirect =
    zone?.rule?.redirects?.["wrong-role"] ||
    zone?.rule?.redirects?.["no-access"] ||
    zone?.rule?.redirects?.["default"] ||
    defaultUnauthorized;

  const failRedirect = hasRoleCond
    ? roleRedirect
    : hasPlanCond
    ? zone?.rule?.redirects?.["wrong-plan"] ||
      zone?.rule?.redirects?.["no-access"] ||
      zone?.rule?.redirects?.["default"] ||
      defaultPricing
    : zone?.rule?.redirects?.["no-auth"] ||
      zone?.rule?.redirects?.["default"] ||
      defaultSignIn;

  const guardBlock = buildNextjsServerGuardBlock({
    allowedUserRoles,
    excludedUserRoles,
    allowedOrgRoles,
    excludedOrgRoles,
    failRedirect,
    roleRedirect,
  });

  return `import React from "react";
${zoneProvidersImportLine}${headerImports}${descriptionDoc}
/**
 * Next.js Protected Section Layout
 * Tier 2 Validation: Deep session & role verification via requireSession() / role guards
 */
export default async function ${componentName}({
  children,
}: {
  children: React.ReactNode;
}) {
${guardBlock}

  return (
${wrappedLayoutBodyJsx}
  );
}
`;
}

/**
 * Generates a server-side DB-check layout.tsx for a server-guard zone.
 * Runs in the Node.js runtime (not Edge) — can call DB functions directly.
 */
export function generateServerGuardLayout(
  groupName: string,
  guard: ServerGuardConfig,
  layoutDescription?: string,
  authNode?: BackendNode,
  hasEventsDrawer: boolean = false,
  hasZoneProviders: boolean = false,
): string {
  const componentName = slugToComponentName(groupName).replace(/Page$/, "") + "Layout";
  const entityLabel = guard.entityLabel || "Entity";
  const failRedirect = guard.failRedirect || authNode?.data?.redirects?.unauthorizedUrl || "/unauthorized";
  const requireSession = guard.requireSession !== false;
  const headerName = guard.headerName || "x-api-key";

  const descriptionDoc = layoutDescription
    ? `\n/**\n * Layout Specification:\n * ${layoutDescription.replace(/\n/g, "\n * ")}\n */`
    : "";

  const sessionImport = requireSession ? `import { auth } from "@/lib/auth";\n` : "";
  const drawerImport = hasEventsDrawer ? `\nimport { LayoutEventsDrawer } from "./_components/LayoutEventsDrawer";` : "";

  const sessionBlock = requireSession
    ? `  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) redirect("/login");\n`
    : "";

  let paramExpr: string;
  if (guard.param === "userId") {
    paramExpr = requireSession
      ? "session.user.id"
      : `"" /* ⚠ param=userId requires a session — enable requireSession or switch param */`;
  } else if (guard.param === "sessionToken") {
    paramExpr = requireSession
      ? "session.token"
      : `"" /* ⚠ param=sessionToken requires a session — enable requireSession or switch param */`;
  } else {
    paramExpr = `(await headers()).get("${headerName}") ?? ""`;
  }

  let guardBlock: string;
  if (guard.checkMode === "dbFunction") {
    const fnName = guard.dbFunctionName || guard.dbFunctionId || "checkAccess";
    guardBlock = `  // Server guard: ${fnName}() on ${entityLabel}
  const guardOk = await db.${entityLabel}.${fnName}(${paramExpr});
  if (!guardOk) redirect("${failRedirect}");\n`;
  } else {
    const fieldName = guard.entityField || "isActive";
    const expected = JSON.stringify(guard.entityFieldExpectedValue ?? "true");
    guardBlock = `  // Server guard: ${entityLabel}.${fieldName} === ${expected}
  const record = await db.${entityLabel}.findByUserId(${paramExpr});
  if (record?.${fieldName} !== ${expected}) redirect("${failRedirect}");\n`;
  }

  const zoneProvidersImport = hasZoneProviders
    ? `import { ZoneProviders } from "./_components/ZoneProviders";\n`
    : "";
  const serverGuardBody = `<div className="min-h-screen flex flex-col bg-background text-foreground">
      <div className="flex-1 flex flex-col min-h-0">{children}</div>${hasEventsDrawer ? `\n      <LayoutEventsDrawer />` : ""}
    </div>`;
  const wrappedServerGuardBody = hasZoneProviders
    ? `<ZoneProviders>\n      ${serverGuardBody}\n    </ZoneProviders>`
    : serverGuardBody;

  return `import React from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@workspace/db";
${zoneProvidersImport}${sessionImport}${descriptionDoc}${drawerImport}
/**
 * Next.js Server Guard Layout — ${groupName}
 * Runs a real DB check on every request (Node.js runtime, not Edge).
 * Generated by Dezign2App — do not edit manually.
 */
export default async function ${componentName}({
  children,
}: {
  children: React.ReactNode;
}) {
${sessionBlock}${guardBlock}
  return (
    ${wrappedServerGuardBody}
  );
}
`;
}

/**
 * Generates section layout files for all route groups present in pagesInfo
 */
export function generateRouteGroupLayouts(
  pagesInfo: PageInfo[],
  isAuthConnected: boolean = true,
  webAppNode?: BackendNode,
  allNodes: BackendNode[] = [],
  allEdges: BackendEdge[] = [],
  authNode?: BackendNode,
  endpoints: (Endpoint & { nodeId: string })[] = [],
  zoneProviders: ZoneProviderEntry[] = [],
): CompiledFile[] {
  const files: CompiledFile[] = [];
  const zones: WebAppZone[] = Array.isArray(webAppNode?.data?.zones)
    ? webAppNode.data.zones
    : [];

  // Collect all unique route group folder paths across pages
  // e.g. "(private)", "(private)/(subscribed)", "(public)"
  const prefixMap = new Map<string, { folderPath: string; leafGroup: string }>();

  pagesInfo.forEach((p) => {
    if (p.routeGroupHierarchy && p.routeGroupHierarchy.length > 0) {
      for (let i = 1; i <= p.routeGroupHierarchy.length; i++) {
        const subHierarchy = p.routeGroupHierarchy.slice(0, i);
        const folderPath = subHierarchy.map((g) => `(${g})`).join("/");
        const leafGroup = subHierarchy[subHierarchy.length - 1] ?? "public";
        prefixMap.set(folderPath, { folderPath, leafGroup });
      }
    } else {
      const g = p.routeGroup || "public";
      prefixMap.set(`(${g})`, { folderPath: `(${g})`, leafGroup: g });
    }
  });

  if (prefixMap.size === 0) {
    prefixMap.set("(public)", { folderPath: "(public)", leafGroup: "public" });
  }

  prefixMap.forEach(({ folderPath, leafGroup }) => {
    const matchedZone = zones.find(
      (z) =>
        z.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") === leafGroup ||
        (leafGroup === "public" && (z.id === "zone-public" || z.accessType === "public")) ||
        (leafGroup === "private" && (z.id === "zone-private" || z.accessType === "protected")),
    );

    // If zone explicitly has layout disabled, skip generating layout.tsx
    if (matchedZone && matchedZone.hasLayout === false) {
      return;
    }

    // Check for layout-level page info
    const layoutPageInfo = pagesInfo.find(
      (p) =>
        p.isLayout &&
        (p.routeGroup === leafGroup ||
          p.routeGroupPath === folderPath),
    );

    // Find any connected layout node for this zone or route group
    const connectedLayoutNode = allNodes.find((n) => {
      if (n.type !== "webPage") return false;
      const isLayout =
        Boolean(n.data?.isLayout) || n.data?.label?.trim().toLowerCase() === "layout";
      if (!isLayout) return false;
      if (layoutPageInfo && n.id === layoutPageInfo.nodeId) return true;
      if (n.data?.routeGroup === leafGroup) return true;
      if (n.data?.path && (n.data.path.includes(folderPath) || n.data.path.includes(leafGroup))) return true;
      if (matchedZone && n.data?.zoneId === matchedZone.id) return true;
      if (matchedZone && webAppNode) {
        return allEdges.some((e) => {
          return (
            (e.source === webAppNode?.id &&
              e.sourceHandle === matchedZone.handleId &&
              e.target === n.id) ||
            (e.target === webAppNode?.id &&
              e.targetHandle === matchedZone.handleId &&
              e.source === n.id)
          );
        });
      }
      return false;
    });

    const resolvedLayoutPageInfo =
      layoutPageInfo ||
      (connectedLayoutNode ? pagesInfo.find((p) => p.isLayout && p.nodeId === connectedLayoutNode.id) : undefined);

    const fallbackLayoutConns: LinkedRealtimeConnectionInfo[] = (
      connectedLayoutNode?.data?.realtimeConnections || []
    ).map((c) => ({
      ...c,
      connectionId: c.id,
      sourceServiceNodeId: c.sourceServiceNodeId,
      sourceServiceName: c.sourceServiceLabel,
    }));

    const layoutRealtimeConns: LinkedRealtimeConnectionInfo[] =
      resolvedLayoutPageInfo?.realtimeConnections?.length
        ? resolvedLayoutPageInfo.realtimeConnections
        : fallbackLayoutConns;

    // Default: JWT-based middleware + requireSession() layout
    const rawSections: PageSection[] = connectedLayoutNode?.data?.sections ?? [];
    const rawEvents: UIEventItem[] = connectedLayoutNode?.data?.events ?? [];
    const layoutSections: PageSection[] =
      rawSections.length > 0
        ? rawSections
        : rawEvents.length > 0
        ? [{ id: "sec-default", name: "Default", actions: rawEvents }]
        : [];

    const extraEvents: UIEventItem[] = rawEvents.filter(
      (e) => !layoutSections.some((sec) => (sec.actions || []).some((act) => act.id === e.id || act.name === e.name)),
    );

    const layoutSidebarSection = layoutSections.find((s: PageSection) =>
      (s.componentBindings || []).some((cb) => cb.componentType === "sidebar"),
    );
    const layoutSidebarComp = layoutSidebarSection?.componentBindings?.find(
      (cb) => cb.componentType === "sidebar",
    );
    const layoutStaticItems = layoutSidebarComp?.propMappings?.sidebarStaticItems || [];
    const layoutSidebarGroups = layoutSidebarComp?.propMappings?.sidebarGroups || [];

    // Compile every action configured in layout sections into standalone action files
    // and compile the exact configured pipeline steps (auth, API, storage, navigation, etc.)
    const layoutActions: { evt: UIEventItem; compName: string }[] = [];
    const allActionsToCompile = [
      ...layoutSections.flatMap((s) => s.actions || []),
      ...extraEvents,
    ];
    allActionsToCompile.forEach((rawEvt, evtIdx) => {
      const enrichedSteps = enrichActionStepsWithTransformerSchemas(rawEvt.actionSteps, allNodes);
      const evt = enrichedSteps !== rawEvt.actionSteps ? { ...rawEvt, actionSteps: enrichedSteps } : rawEvt;
      const evtName = evt.name || "Action";
      const evtType = evt.event || "click";
      const compName = slugToComponentName(labelToSlug(evtName, evtIdx)).replace(/Page$/, "Action");
      layoutActions.push({ evt, compName });

      let link = connectedLayoutNode
        ? resolveLinkedEndpoint(connectedLayoutNode.id, evt.id, allNodes, allEdges, endpoints)
        : null;
      if (!link && Array.isArray(evt.actionSteps)) {
        link = resolveActionStepEndpointLink(evt.actionSteps, allNodes, endpoints);
      }

      const actionCode = generateEventComponent(
        evtName,
        evtType,
        link?.fullUrl || evt.url || "",
        link?.method || evt.method || "POST",
        compName,
        evt.targetRoute,
        undefined,
        link ? (Boolean(authNode) && link.requireAuth !== false) : Boolean(authNode),
        undefined,
        undefined,
        undefined,
        evt,
        link?.endpoint,
        link?.serviceName,
      );

      files.push({
        filename: `app/${folderPath}/_components/${compName}.tsx`,
        language: "typescript",
        content: actionCode,
      });
    });

    const LIFECYCLE_EVENT_NAMES = new Set(["onMount", "mount", "pageLoad"]);
    const layoutOnMountActions = layoutActions.filter(
      (a) =>
        LIFECYCLE_EVENT_NAMES.has(a.evt.event || "") ||
        LIFECYCLE_EVENT_NAMES.has(a.evt.name || ""),
    );

    const hasStoreActions =
      Array.isArray(connectedLayoutNode?.data?.actions) &&
      connectedLayoutNode.data.actions.length > 0;

    const isActionItem = (sItem: { itemType?: string; actionId?: string; actionName?: string; name?: string }) =>
      sItem.itemType === "action" ||
      Boolean(sItem.actionId || sItem.actionName) ||
      layoutActions.some((a) => a.evt.id === sItem.actionId || a.evt.name === sItem.actionName || a.evt.name === sItem.name);

    const hasSidebarActionBtns =
      layoutStaticItems.some(isActionItem) ||
      layoutSidebarGroups.some((grp: { items?: Array<{ itemType?: string; actionId?: string; actionName?: string; name?: string }> }) =>
        (grp.items || []).some(isActionItem),
      ) ||
      layoutActions.some((a) => !LIFECYCLE_EVENT_NAMES.has(a.evt.event || "") && !LIFECYCLE_EVENT_NAMES.has(a.evt.name || ""));

    const hasEventsDrawer =
      (Array.isArray(layoutRealtimeConns) && layoutRealtimeConns.length > 0) ||
      layoutActions.length > 0 ||
      hasSidebarActionBtns ||
      hasStoreActions ||
      layoutOnMountActions.length > 0;

    if (hasEventsDrawer) {
      files.push({
        filename: `app/${folderPath}/_components/LayoutEventsDrawer.tsx`,
        language: "typescript",
        content: generateLayoutEventsDrawer(
          layoutRealtimeConns,
          Boolean(authNode),
          leafGroup,
          layoutOnMountActions,
        ),
      });
    }

    if (hasSidebarActionBtns) {
      files.push({
        filename: `app/${folderPath}/_components/SidebarActionButton.tsx`,
        language: "typescript",
        content: generateSidebarActionButtonCode(layoutActions),
      });
    }

    const hasDynamicSidebarGroups =
      layoutSidebarGroups.some((grp: { mode?: string }) => grp.mode === "dynamic") ||
      layoutSidebarComp?.propMappings?.sidebarNavMode === "dynamic";

    if (hasDynamicSidebarGroups) {
      files.push({
        filename: `app/${folderPath}/_components/SidebarDynamicGroup.tsx`,
        language: "typescript",
        content: generateSidebarDynamicGroupCode(layoutSidebarGroups, allNodes),
      });
    }

    // If layout node has custom source code written in Studio or AI, use it directly
    if (connectedLayoutNode?.data?.pageSourceCode) {
      files.push({
        filename: `app/${folderPath}/layout.tsx`,
        language: "typescript",
        content: connectedLayoutNode.data.pageSourceCode,
      });
      return;
    }

    // If layout node uses the recursive Studio v2 tree, compile its Shell component + CSS Module
    let studioShellName: string | undefined;
    if (
      connectedLayoutNode?.data?.studioSchemaVersion === 2 &&
      connectedLayoutNode?.data?.studioRoot
    ) {
      const baseShellName =
        slugToComponentName(leafGroup).replace(/Page$/, "") + "LayoutShell";
      const webAppCustomComponents =
        webAppNode?.data?.customComponents ||
        allNodes.find(
          (n) =>
            n.type === "webApp" &&
            Array.isArray(n.data?.customComponents) &&
            n.data.customComponents.length > 0,
        )?.data?.customComponents ||
        [];
      const compiledShellFiles = compileStudioTreeToFiles({
        rootFrame: connectedLayoutNode.data.studioRoot,
        outputDir: `app/${folderPath}/_components`,
        compName: baseShellName,
        isLayout: true,
        sections: layoutSections,
        customComponents: webAppCustomComponents,
      });
      files.push(...compiledShellFiles);
      studioShellName = baseShellName;
    }

    // Resolve zone-scoped Context Providers matching this zone
    const matchedZoneProviders = zoneProviders.filter((zp) => {
      if (!zp.zoneId) return false;
      if (matchedZone?.id && zp.zoneId === matchedZone.id) return true;
      const normalizedZp = zp.zoneId.toLowerCase().replace(/^zone-/, "");
      return normalizedZp === leafGroup.toLowerCase();
    });
    const hasZoneProviders = matchedZoneProviders.length > 0;
    if (hasZoneProviders) {
      files.push(generateZoneProvidersFile(folderPath, matchedZoneProviders));
    }

    // Server-guard zones get a DB-check layout instead of the JWT requireSession() layout
    if (
      matchedZone?.protectionMode === "server-guard" &&
      matchedZone.serverGuard?.entityNodeId
    ) {
      files.push({
        filename: `app/${folderPath}/layout.tsx`,
        language: "typescript",
        content: generateServerGuardLayout(
          leafGroup,
          matchedZone.serverGuard,
          connectedLayoutNode?.data?.description || matchedZone.layoutDescription,
          authNode,
          hasEventsDrawer,
          hasZoneProviders,
        ),
      });
      return; // don't fall through to generateSectionLayout
    }

    files.push({
      filename: `app/${folderPath}/layout.tsx`,
      language: "typescript",
      content: generateSectionLayout(
        leafGroup,
        isAuthConnected,
        connectedLayoutNode?.data?.description || matchedZone?.layoutDescription,
        matchedZone,
        connectedLayoutNode,
        authNode,
        hasEventsDrawer,
        allNodes,
        studioShellName,
        hasZoneProviders,
      ),
    });
  });

  return files;
}

export function generateSidebarActionButtonCode(
  layoutActions: { evt: UIEventItem; compName: string }[] = [],
): string {
  const uniqueImports = new Map<string, string>();
  const handlerMap = new Map<string, string>();

  layoutActions.forEach((a) => {
    uniqueImports.set(
      a.compName,
      `import { handle${a.compName} } from "./${a.compName}";`,
    );

    const cleanName = (a.evt.name || "").trim().toLowerCase();
    if (cleanName) {
      handlerMap.set(cleanName, `  "${cleanName}": (ctx?: SidebarActionContext) => handle${a.compName}(ctx),`);
    }
    if (a.evt.name) {
      handlerMap.set(a.evt.name, `  "${a.evt.name}": (ctx?: SidebarActionContext) => handle${a.compName}(ctx),`);
    }
    if (a.evt.id) {
      handlerMap.set(a.evt.id, `  "${a.evt.id}": (ctx?: SidebarActionContext) => handle${a.compName}(ctx),`);
    }
    handlerMap.set(a.compName, `  "${a.compName}": (ctx?: SidebarActionContext) => handle${a.compName}(ctx),`);
    handlerMap.set(a.compName.toLowerCase(), `  "${a.compName.toLowerCase()}": (ctx?: SidebarActionContext) => handle${a.compName}(ctx),`);
  });

  const actionImports = Array.from(uniqueImports.values()).join("\n");
  const handlerEntries = Array.from(handlerMap.values()).join("\n");

  return `"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { SidebarMenuButton } from "@workspace/ui/components/sidebar";
import { executeApiAction } from "@/lib/api-client";
${actionImports ? `${actionImports}\n` : ""}
export type SidebarActionTrigger = (
  eventName: string,
  eventType: string,
  url: string,
  method: string,
  requireAuth?: boolean,
  customHeaders?: Record<string, string>,
  queryParams?: Record<string, string>,
  requestBody?: Record<string, string | number | boolean | null | undefined>,
) => Promise<unknown> | void;

export interface SidebarActionContext {
  onTrigger?: SidebarActionTrigger;
  router?: { push: (href: string) => void; replace?: (href: string) => void };
  routeParams?: Record<string, string | string[] | undefined>;
  routeSearchParams?: Record<string, string | string[] | undefined> | URLSearchParams;
}

export interface SidebarActionButtonProps {
  actionName?: string;
  actionId?: string;
  eventType?: string;
  tooltip?: string;
  className?: string;
  children?: React.ReactNode;
}

const actionHandlers: Record<string, (ctx?: SidebarActionContext) => Promise<unknown>> = {
${handlerEntries}
};

export function SidebarActionButton({
  actionName = "action",
  actionId,
  eventType = "click",
  tooltip,
  className,
  children,
}: SidebarActionButtonProps) {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const showDebugLogs =
    process.env.NEXT_PUBLIC_ENABLE_DEBUG_LOGS?.trim().toLowerCase() === "true" ||
    process.env.NEXT_PUBLIC_ENABLE_DEBUG_UI?.trim().toLowerCase() === "true";

  const handleClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    const timestamp = new Date().toLocaleTimeString();
    const logId = Math.random().toString(36).substring(2, 9);
    const resolvedEventType = (eventType || "click").toUpperCase();
    let loggedViaTrigger = false;

    const onTrigger: SidebarActionTrigger = async (
      eventName: string,
      eventType: string,
      url: string,
      method: string,
      requireAuth?: boolean,
      customHeaders?: Record<string, string>,
      queryParams?: Record<string, string>,
      requestBody?: Record<string, string | number | boolean | null | undefined>,
    ): Promise<unknown> => {
      loggedViaTrigger = true;
      try {
        const result = await executeApiAction({
          eventName,
          eventType,
          url,
          method,
          requireAuth,
          customHeaders,
          queryParams,
          requestBody,
          emitLog: false,
          logId,
        });
        if (showDebugLogs && typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("dezign:layout-log", {
              detail: {
                id: logId,
                eventName,
                eventType: eventType || resolvedEventType,
                timestamp,
                url: result.url || result.targetUrl || url || "N/A",
                method: method || "TRIGGER",
                status: result.status,
                payload: requestBody,
                data: result.data,
                error: result.error,
              },
            })
          );
        }
        return result.data;
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : "Request failed";
        if (showDebugLogs && typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("dezign:layout-log", {
              detail: {
                id: logId,
                eventName,
                eventType: eventType || resolvedEventType,
                timestamp,
                url: url || "N/A",
                method: method || "TRIGGER",
                error: errorMessage,
                data: null,
              },
            })
          );
        }
        return { error: errorMessage };
      }
    };

    try {
      const clean = actionName.trim().toLowerCase();
      const handler =
        (actionId && actionHandlers[actionId]) ||
        (actionName && actionHandlers[actionName]) ||
        (clean && actionHandlers[clean]);

      if (handler) {
        const markLogged = () => {
          loggedViaTrigger = true;
        };
        if (showDebugLogs && typeof window !== "undefined") {
          window.addEventListener("dezign:layout-log", markLogged);
        }
        let result: unknown;
        try {
          result = await handler({ onTrigger, router });
        } finally {
          if (showDebugLogs && typeof window !== "undefined") {
            window.removeEventListener("dezign:layout-log", markLogged);
          }
        }
        if (showDebugLogs && !loggedViaTrigger && typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("dezign:layout-log", {
              detail: {
                id: logId,
                eventName: actionName,
                eventType: resolvedEventType,
                timestamp,
                status: 200,
                data: result !== undefined ? result : { success: true },
              },
            })
          );
        }
        return;
      }

      window.dispatchEvent(
        new CustomEvent("dezign:action", {
          detail: { actionName, actionId, eventType: resolvedEventType },
        })
      );
      if (showDebugLogs && typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("dezign:layout-log", {
            detail: {
              id: logId,
              eventName: actionName,
              eventType: resolvedEventType,
              timestamp,
              data: { actionName, actionId },
            },
          })
        );
      }
    } catch (err) {
      console.error(\`Failed to execute action \${actionName}:\`, err);
      if (showDebugLogs && typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("dezign:layout-log", {
            detail: {
              id: logId,
              eventName: actionName,
              eventType: resolvedEventType,
              timestamp,
              error: err instanceof Error ? err.message : String(err),
              data: null,
            },
          })
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <SidebarMenuButton
      tooltip={tooltip || actionName}
      className={className}
      onClick={handleClick}
      disabled={isSubmitting}
    >
      {children}
    </SidebarMenuButton>
  );
}

export default SidebarActionButton;
`;
}

function toPascalCase(str: string): string {
  const clean = str.trim();
  if (!clean) return "App";
  if (/[\s\-_]/.test(clean)) {
    return clean
      .split(/[\s\-_]+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join("");
  }
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function toCamelCase(str: string): string {
  const clean = str.trim();
  if (!clean) return "app";
  if (/[\s\-_]/.test(clean)) {
    const words = clean.split(/[\s\-_]+/);
    return words[0]!.toLowerCase() + words.slice(1).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("");
  }
  return clean.charAt(0).toLowerCase() + clean.slice(1);
}

export function generateSidebarDynamicGroupCode(
  sidebarGroups: SidebarGroupConfig[] = [],
  allNodes: BackendNode[] = [],
): string {
  const storeNames = new Set<string>();
  sidebarGroups.forEach((g) => {
    if (g.navStoreName) {
      const clean = g.navStoreName.trim();
      const hook = toCamelCase(clean).startsWith("use")
        ? toCamelCase(clean)
        : `use${toPascalCase(clean)}`;
      storeNames.add(hook);
    }
  });

  allNodes
    .filter((n) => n.type === "state_store")
    .forEach((n) => {
      const sName = n.data?.storeName || n.data?.label || "AppStore";
      const clean = sName.trim();
      const hook = toCamelCase(clean).startsWith("use")
        ? toCamelCase(clean)
        : `use${toPascalCase(clean)}`;
      storeNames.add(hook);
    });

  if (storeNames.size === 0) {
    storeNames.add("useAppStore");
  }

  const storeImports = Array.from(storeNames).join(", ");
  const defaultHook = Array.from(storeNames)[0] || "useAppStore";

  const allBindings = new Set<string>();
  sidebarGroups.forEach((g) => {
    if (g.navBinding) {
      allBindings.add(g.navBinding.trim());
    }
  });

  allNodes
    .filter((n) => n.type === "state_store")
    .forEach((n) => {
      const fields = n.data?.fields;
      if (Array.isArray(fields)) {
        fields.forEach((f: { name?: string; type?: string }) => {
          if (f.name && (f.type?.includes("[]") || f.type?.includes("Array"))) {
            allBindings.add(f.name.trim());
          }
        });
      }
    });

  const switchCases = Array.from(allBindings)
    .map(
      (b) => `      case "${b}":
        return "${b}" in store && Array.isArray(store.${b})
          ? store.${b}.map((item) => toDynamicItem(item))
          : [];`,
    )
    .join("\n");

  return `"use client";

import React from "react";
import Link from "next/link";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
} from "@workspace/ui/components/sidebar";
import { Folder } from "lucide-react";
import { ${storeImports} } from "@/lib/stores";

export type DynamicNavigationItem = Record<string, string | number | boolean | null | undefined>;

function toDynamicItem(raw: object): DynamicNavigationItem {
  const result: DynamicNavigationItem = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean" || v === null) {
      result[k] = v;
    }
  }
  return result;
}

export interface SidebarDynamicGroupProps {
  label?: string;
  storeVar?: string;
  storeName?: string;
  labelField?: string;
  labelMode?: "field" | "inline";
  linkPattern?: string;
  linkMode?: "field" | "inline";
  keyField?: string;
  keyMode?: "field" | "inline";
  emptyText?: string;
}

export function SidebarDynamicGroup({
  label = "Navigation",
  storeVar = "",
  labelField = "title",
  labelMode = "field",
  linkPattern = "",
  linkMode = "field",
  keyField = "id",
  keyMode = "field",
  emptyText,
}: SidebarDynamicGroupProps) {
  const store = ${defaultHook}();

  const getStoreItems = (): DynamicNavigationItem[] => {
    switch (storeVar) {
${switchCases}
      default:
        return [];
    }
  };

  const items: DynamicNavigationItem[] = getStoreItems();

  const resolveLink = (item: DynamicNavigationItem): string => {
    if (linkMode === "field" && linkPattern) {
      const rawVal = item[linkPattern];
      if (rawVal !== undefined && rawVal !== null) {
        const valStr = String(rawVal);
        if (valStr.startsWith("/") || valStr.startsWith("http")) {
          return valStr;
        }
        return "/" + valStr;
      }
    }
    if (linkPattern) {
      let url = linkPattern.replace(
        /\\$\{([^}]+)\}|\\{([^}]+)\\}|\\[([^\\]]+)\\]|:([a-zA-Z0-9_]+)/g,
        (_match: string, a?: string, b?: string, c?: string, d?: string): string => {
          const k = a || b || c || d;
          if (k && item[k] !== undefined && item[k] !== null) {
            return String(item[k]);
          }
          return "";
        },
      );
      if (!url.startsWith("/") && !url.startsWith("http")) {
        url = "/" + url;
      }
      return url;
    }
    const defaultLink = item["link"] || item["href"] || item["url"];
    if (typeof defaultLink === "string") return defaultLink;
    return "#";
  };

  const resolveLabel = (item: DynamicNavigationItem): string => {
    if (labelMode === "inline" && labelField) {
      return labelField.replace(/\\$\{([^}]+)\}|\\{([^}]+)\\}/g, (_m: string, a?: string, b?: string): string => {
        const k = a || b;
        if (k && item[k] !== undefined && item[k] !== null) {
          return String(item[k]);
        }
        return "";
      });
    }
    if (labelField && item[labelField] !== undefined && item[labelField] !== null) {
      return String(item[labelField]);
    }
    const defaultLabel = item["title"] || item["name"] || item["label"];
    if (typeof defaultLabel === "string") return defaultLabel;
    return "Item";
  };

  const resolveKey = (item: DynamicNavigationItem, fallbackIdx: number): string => {
    if (keyMode === "inline" && keyField) {
      return keyField.replace(/\\$\{([^}]+)\}|\\{([^}]+)\\}/g, (_m: string, a?: string, b?: string): string => {
        const k = a || b;
        if (k && item[k] !== undefined && item[k] !== null) {
          return String(item[k]);
        }
        return "";
      });
    }
    if (keyField && item[keyField] !== undefined && item[keyField] !== null) {
      return String(item[keyField]);
    }
    const defaultId = item["id"];
    if (typeof defaultId === "string" || typeof defaultId === "number") return String(defaultId);
    return String(fallbackIdx);
  };

  return (
    <SidebarGroup>
      {label && <SidebarGroupLabel className="text-[10px]">{label}</SidebarGroupLabel>}
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((item: DynamicNavigationItem, idx: number) => {
            const itemKey = resolveKey(item, idx);
            const itemLabel = resolveLabel(item);
            const itemHref = resolveLink(item);

            return (
              <SidebarMenuItem key={itemKey}>
                <SidebarMenuButton
                  asChild
                  tooltip={itemLabel}
                  className="transition-all duration-150 ease-in-out cursor-pointer hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                >
                  <Link href={itemHref} className="text-xs">
                    <Folder className="size-3.5 shrink-0 mr-2 inline-block transition-transform duration-150 group-hover/menu-item:scale-105" />
                    <span className="truncate">{itemLabel}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
          {items.length === 0 && emptyText && (
            <div className="px-3 py-2 text-[11px] text-muted-foreground/70 italic">
              {emptyText}
            </div>
          )}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

export default SidebarDynamicGroup;
`;
}
