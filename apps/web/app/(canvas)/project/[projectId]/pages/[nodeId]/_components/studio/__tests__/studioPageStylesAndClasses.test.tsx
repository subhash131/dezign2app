import { describe, expect, it } from "vitest";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
  type StudioFrameNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { generatePageCode } from "@/lib/compiler/webClients/nextjs/v16/pageGenerators";

describe("Studio page generation styles and classes", () => {
  it("does not constrain StudioPageView inside auth max-w-md or centered wrappers", () => {
    const code = generatePageCode(
      {
        nodeId: "page-login",
        label: "Login",
        slug: "login",
        componentName: "LoginPage",
        routePath: "/login",
        isRoot: false,
        isDynamic: false,
        realtimeConnections: [],
      },
      "",
      [
        {
          id: "studio-page-view",
          name: "StudioPageView",
          folderName: "studio",
          componentName: "StudioPageView",
          renderMode: "client",
          loadStrategy: "eager",
          actions: [],
          hasSidebar: false,
          hasChat: false,
          hasComponentBindings: true,
          hasAuthActions: true,
        },
      ],
      { framework: "better_auth" },
    );

    expect(code).toContain(
      '<main className="min-h-screen w-full bg-background text-foreground flex flex-col font-sans">',
    );
    expect(code).not.toContain("max-w-md");
    expect(code).not.toContain("items-center justify-center");
  });

  it("emits customClassName on frames and components, preserves hidden display:none, and uses flex: 1 0 auto on root fill", () => {
    let root = buildDefaultPageStudioRoot("Login", false);
    root = {
      ...root,
      style: { customClassName: "bg-card border rounded-lg" },
    };

    const hiddenFrame: StudioFrameNode = {
      id: "frame-hidden",
      nodeType: "frame",
      name: "Hidden Frame",
      label: "Hidden Frame",
      hidden: true,
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      frameLayout: {
        display: "stack-v",
        gap: 8,
        alignItems: "stretch",
        justifyContent: "start",
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
      },
      children: [],
    };
    root = insertStudioNode(root, root.id, hiddenFrame, 0);

    const inputNode = buildDefaultStudioNode({
      id: "comp-input-1",
      name: "Email",
      componentType: "input",
    });
    if (inputNode.nodeType !== "component") {
      throw new Error("Expected input node to have nodeType 'component'");
    }
    inputNode.style = { customClassName: "ring-1 ring-primary" };
    root = insertStudioNode(root, root.id, inputNode, 1);

    const files = compileStudioTreeToFiles({
      rootFrame: root,
      outputDir: "app/login/_components/studio",
      compName: "StudioPageView",
    });

    const tsx = files.find((f) => f.filename.endsWith("StudioPageView.tsx"))?.content ?? "";
    const css =
      files.find((f) => f.filename.endsWith("StudioPageView.module.css"))?.content ?? "";

    expect(tsx).toContain(
      `className={[styles.node_${root.id.replace(/[^a-zA-Z0-9_]/g, "_")}, "bg-card border rounded-lg"].join(" ")}`,
    );
    expect(tsx).toContain(
      `className={[styles.node_comp_input_1, "ring-1 ring-primary"].join(" ")}`,
    );

    const rootRuleMatch = css.match(
      new RegExp(`\\.node_${root.id.replace(/[^a-zA-Z0-9_]/g, "_")} \\{[\\s\\S]*?\\}`),
    );
    expect(rootRuleMatch?.[0]).toContain("flex: 1 0 auto;");

    const hiddenRuleMatch = css.match(/\.node_frame_hidden \{[\s\S]*?\}/);
    expect(hiddenRuleMatch?.[0]).toContain("display: none;");
    expect(hiddenRuleMatch?.[0].lastIndexOf("display: none;")).toBeGreaterThan(
      hiddenRuleMatch?.[0].lastIndexOf("display: flex;") ?? -1,
    );
  });
});
