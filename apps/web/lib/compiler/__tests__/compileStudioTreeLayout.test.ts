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
});
