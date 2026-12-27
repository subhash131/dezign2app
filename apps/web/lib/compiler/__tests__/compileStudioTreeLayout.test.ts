import { describe, expect, it } from "vitest";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
} from "@workspace/canvas";
import type { BackendEdge, BackendNode } from "@/types/canvas";
import { compileWebPageNodes } from "../compileWebPageNode";

describe("Next.js v16 Framer Studio Tree Compiler (Layouts & Pages)", () => {
  it("compiles Studio v2 Layout with {children} slot and Studio v2 Page into Flexbox CSS Modules without grid tracks", () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "StudioApp",
        appSlug: "studio-app",
        zones: [
          {
            id: "zone-public",
            name: "Public",
            handleId: "public-in",
            accessType: "public",
          },
        ],
      },
    };

    const layoutRootBase = buildDefaultPageStudioRoot("PublicLayout", true);
    const navRow = buildDefaultStudioNode({
      id: "nav-row",
      name: "Header",
      componentType: "stack-h",
    });
    const brandLink = buildDefaultStudioNode({
      id: "brand-link",
      name: "HomeLink",
      componentType: "link",
    });
    brandLink.label = "Acme";
    if (brandLink.nodeType === "component") {
      brandLink.href = "/";
    }
    let layoutRoot = insertStudioNode(layoutRootBase, layoutRootBase.id, navRow, 0);
    layoutRoot = insertStudioNode(layoutRoot, navRow.id, brandLink, 0);

    const layoutNode: BackendNode = {
      id: "layout-pub",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "layout",
        isLayout: true,
        zoneId: "zone-public",
        studioEnabled: true,
        studioSchemaVersion: 2,
        studioRoot: layoutRoot,
      },
    };

    const pageBase = buildDefaultPageStudioRoot("HomePage", false);
    const heroHeading = buildDefaultStudioNode({
      id: "hero-heading",
      name: "HeroHeading",
      componentType: "text",
    });
    heroHeading.label = "Welcome to Framer Studio";
    heroHeading.responsive = {
      mobile: { fontSize: "lg" },
    };
    const pageRoot = insertStudioNode(pageBase, pageBase.id, heroHeading, 0);

    const pageNode: BackendNode = {
      id: "page-home",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "/",
        isRoot: true,
        zoneId: "zone-public",
        studioEnabled: true,
        studioSchemaVersion: 2,
        studioRoot: pageRoot,
        sections: [
          {
            id: "sec-main",
            name: "Main",
            renderMode: "client",
            actions: [],
            componentBindings: [],
          },
        ],
      },
    };

    const edges: BackendEdge[] = [];
    const result = compileWebPageNodes(
      [layoutNode, pageNode],
      [],
      [],
      [webAppNode, layoutNode, pageNode],
      edges,
      "StudioApp",
      [],
      "studio-app",
      webAppNode,
    );

    const groupLayoutFile = result.files.find(
      (f) => f.filename === "app/(public)/layout.tsx",
    );
    const layoutShellTsx = result.files.find(
      (f) => f.filename === "app/(public)/_components/PublicLayoutShell.tsx",
    );
    const layoutShellCss = result.files.find(
      (f) => f.filename === "app/(public)/_components/PublicLayoutShell.module.css",
    );
    const pageViewTsx = result.files.find(
      (f) => f.filename === "app/(public)/_components/studio/StudioPageView.tsx",
    );
    const pageViewCss = result.files.find(
      (f) => f.filename === "app/(public)/_components/studio/StudioPageView.module.css",
    );

    expect(groupLayoutFile?.content).toContain("PublicLayoutShell");
    expect(groupLayoutFile?.content).toContain("<PublicLayoutShell>{children}</PublicLayoutShell>");

    expect(layoutShellTsx?.content).toContain("{children}");
    expect(layoutShellTsx?.content).toContain('import Link from "next/link"');
    expect(layoutShellCss?.content).toContain("display: flex;");
    expect(layoutShellCss?.content).toContain("flex-direction: row;");

    expect(pageViewTsx?.content).toContain("Welcome to Framer Studio");
    expect(pageViewCss?.content).toContain("@media (max-width: 767px)");
    expect(pageViewCss?.content).not.toContain("grid-column:");
  });

  it("compiles viewport 100vh/100vw sizing and full-height flex-1 min-h-0 chain for chat-style internal scroll", () => {
    const webAppNode: BackendNode = {
      id: "webapp-chat",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "ChatApp",
        appSlug: "chat-app",
        zones: [
          {
            id: "zone-public",
            name: "Public",
            handleId: "public-in",
            accessType: "public",
          },
        ],
      },
    };

    const pageRootBase = buildDefaultPageStudioRoot("ChatPage", false);
    pageRootBase.layout = {
      position: "relative",
      widthMode: "viewport",
      widthValue: "100vw",
      heightMode: "viewport",
      heightValue: "100dvh",
      overflow: "hidden",
    };

    const chatScrollFrame = buildDefaultStudioNode({
      id: "chat-scroll",
      name: "Messages",
      componentType: "stack-v",
    });
    chatScrollFrame.layout = {
      position: "relative",
      widthMode: "fill",
      heightMode: "fill",
      overflow: "auto",
    };

    const chatRoot = insertStudioNode(pageRootBase, pageRootBase.id, chatScrollFrame, 0);

    const pageNode: BackendNode = {
      id: "page-chat",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/",
        isRoot: true,
        zoneId: "zone-public",
        studioEnabled: true,
        studioSchemaVersion: 2,
        studioRoot: chatRoot,
      },
    };

    const result = compileWebPageNodes(
      [pageNode],
      [],
      [],
      [webAppNode, pageNode],
      [],
      "ChatApp",
      [],
      "chat-app",
      webAppNode,
    );

    const rootLayout = result.files.find((f) => f.filename === "app/layout.tsx");
    const pageViewCss = result.files.find(
      (f) => f.filename === "app/(public)/_components/studio/StudioPageView.module.css",
    );

    expect(rootLayout?.content).toContain('className="flex-1 flex flex-col min-h-0"');
    expect(pageViewCss?.content).toContain("width: 100vw;");
    expect(pageViewCss?.content).toContain("height: 100dvh;");
    expect(pageViewCss?.content).toContain("overflow: hidden;");
    expect(pageViewCss?.content).toContain("flex: 1 1 0%;");
    expect(pageViewCss?.content).toContain("min-height: 0;");
    expect(pageViewCss?.content).toContain("overflow: auto;");
  });

  it("compiles standalone icon bricks and inline lucide icons on button and badge bricks", () => {
    const webAppNode: BackendNode = {
      id: "webapp-icons",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "IconApp",
        appSlug: "icon-app",
        zones: [{ id: "zone-public", name: "Public", handleId: "public-in", accessType: "public" }],
      },
    };

    const pageBase = buildDefaultPageStudioRoot("IconsPage", false);
    const iconBrick = buildDefaultStudioNode({
      id: "icon-1",
      name: "StarIcon",
      componentType: "icon",
    });
    if (iconBrick.nodeType === "component") {
      iconBrick.bindings = {
        icon: { kind: "static", value: "star" },
        iconSize: { kind: "static", value: 24 },
      };
    }

    const btnBrick = buildDefaultStudioNode({
      id: "btn-1",
      name: "CreateButton",
      componentType: "button",
    });
    btnBrick.label = "Create";
    if (btnBrick.nodeType === "component") {
      btnBrick.bindings = {
        icon: { kind: "static", value: "plus" },
        iconPosition: { kind: "static", value: "left" },
      };
    }

    const badgeBrick = buildDefaultStudioNode({
      id: "badge-1",
      name: "VerifiedBadge",
      componentType: "badge",
    });
    badgeBrick.label = "Verified";
    if (badgeBrick.nodeType === "component") {
      badgeBrick.bindings = {
        icon: { kind: "static", value: "check-circle-2" },
        iconPosition: { kind: "static", value: "right" },
      };
    }

    let pageRoot = insertStudioNode(pageBase, pageBase.id, iconBrick, 0);
    pageRoot = insertStudioNode(pageRoot, pageRoot.id, btnBrick, 1);
    pageRoot = insertStudioNode(pageRoot, pageRoot.id, badgeBrick, 2);

    const pageNode: BackendNode = {
      id: "page-icons",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/",
        isRoot: true,
        zoneId: "zone-public",
        studioEnabled: true,
        studioSchemaVersion: 2,
        studioRoot: pageRoot,
      },
    };

    const result = compileWebPageNodes(
      [pageNode],
      [],
      [],
      [webAppNode, pageNode],
      [],
      "IconApp",
      [],
      "icon-app",
      webAppNode,
    );

    const pageViewTsx = result.files.find(
      (f) => f.filename === "app/(public)/_components/studio/StudioPageView.tsx",
    );

    expect(pageViewTsx?.content).toContain(
      'import { CheckCircle2, Plus, Star } from "lucide-react";',
    );
    expect(pageViewTsx?.content).toContain("<Star size={24} strokeWidth={2}");
    expect(pageViewTsx?.content).toContain('<Plus className="size-4 shrink-0" />');
    expect(pageViewTsx?.content).toContain('<CheckCircle2 className="size-3 shrink-0" />');
  });

  it("imports page-scoped unmount actions from ./studio on Studio v2 pages (including nested SSR client views)", () => {
    const webAppNode: BackendNode = {
      id: "webapp-unmount",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "ChatApp",
        appSlug: "chat-app",
        zones: [
          {
            id: "zone-private",
            name: "Private",
            handleId: "private-in",
            accessType: "protected",
          },
        ],
      },
    };

    const pageRoot = buildDefaultPageStudioRoot("ConversationPage", false);

    const pageNode: BackendNode = {
      id: "page-conversation",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/conversation",
        routeGroup: "private",
        zoneId: "zone-private",
        studioEnabled: true,
        studioSchemaVersion: 2,
        studioRoot: pageRoot,
        sections: [
          {
            id: "sec-main",
            name: "Main Content",
            renderMode: "client",
            componentBindings: [],
            actions: [
              {
                id: "act-mount-ssr",
                name: "loadChannels",
                event: "onMount",
                mountConfig: { strategy: "ssr", cacheMode: "no-store" },
                url: "/api/channels",
                method: "GET",
              },
              {
                id: "act-unmount",
                name: "handleChannelLeaveUnmount",
                event: "unmount",
                unmountConfig: { scope: "page", keepalive: true },
                actionSteps: [
                  {
                    id: "step-cleanup",
                    order: 1,
                    type: "custom_code",
                    code: 'console.info("leaving channel");',
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const result = compileWebPageNodes(
      [pageNode],
      [],
      [],
      [webAppNode, pageNode],
      [],
      "ChatApp",
      [],
      "chat-app",
      webAppNode,
    );

    const handlerFile = result.files.find(
      (f) =>
        f.filename ===
        "app/(private)/conversation/_components/studio/HandlechannelleaveunmountAction.ts",
    );
    expect(handlerFile).toBeDefined();

    const clientFile = result.files.find(
      (f) =>
        f.filename ===
        "app/(private)/conversation/_components/ConversationPageClient.tsx",
    );
    expect(clientFile).toBeDefined();
    expect(clientFile!.content).toContain(
      'import { handleHandlechannelleaveunmountAction } from "./studio/HandlechannelleaveunmountAction";',
    );
    expect(clientFile!.content).not.toContain("./main-content/HandlechannelleaveunmountAction");
  });
});
