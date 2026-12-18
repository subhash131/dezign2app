import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
  StudioComponentNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioNodeRenderer } from "../StudioNodeRenderer";

describe("Badge Studio primitive & compiler", () => {
  it("renders Badge variants, inline-start/inline-end icon, spinner, and supports click selection", () => {
    const built = buildDefaultStudioNode({
      id: "bdg-1",
      name: "Verified",
      componentType: "badge",
    }) as StudioComponentNode;
    built.variant = "ghost";
    built.propMappings = { icon: "BadgeCheck", iconPosition: "right" };

    const onSelectNode = vi.fn();
    const { container } = render(
      <StudioNodeRenderer
        node={built}
        viewport="desktop"
        selectedNodeId={built.id}
        hoveredNodeId={null}
        readOnly={false}
        devicePreview={false}
        showInlineSelection={true}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={onSelectNode}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    const badgeEl = container.querySelector('[data-slot="badge"]') as HTMLElement;
    expect(badgeEl).toBeTruthy();
    expect(badgeEl.getAttribute("data-variant")).toBe("ghost");
    expect(badgeEl.querySelector('[data-icon="inline-end"]')).toBeInTheDocument();

    const wrapper = container.querySelector(`[data-node-id="${built.id}"]`) as HTMLElement;
    expect(wrapper.querySelector(".ring-2.ring-violet-500")).toBeInTheDocument();

    fireEvent.click(badgeEl);
    expect(onSelectNode).toHaveBeenCalledWith(built.id);
  });

  it("compiles Badge with variants, data-icon, Spinner, and asChild link", () => {
    const root = buildDefaultPageStudioRoot("Tags", false);

    const spinnerBadge = buildDefaultStudioNode({
      id: "bdg-spin",
      name: "Generating",
      componentType: "badge",
    }) as StudioComponentNode;
    spinnerBadge.variant = "secondary";
    spinnerBadge.bindings = {
      loading: { kind: "static", value: true },
    };

    const linkBadge = buildDefaultStudioNode({
      id: "bdg-link",
      name: "Docs",
      componentType: "badge",
    }) as StudioComponentNode;
    linkBadge.variant = "link";
    linkBadge.href = "/docs";
    linkBadge.propMappings = { icon: "ArrowUpRight", iconPosition: "right" };

    let studioRoot = insertStudioNode(root, root.id, spinnerBadge, 0);
    studioRoot = insertStudioNode(studioRoot, studioRoot.id, linkBadge, 1);

    const files = compileStudioTreeToFiles({
      rootFrame: studioRoot,
      outputDir: "app/tags",
      compName: "TagsPage",
    });
    const pageFile = files[files.length - 1]?.content ?? "";
    expect(pageFile).toContain('<Badge variant="secondary"><Spinner data-icon="inline-start" />');
    expect(pageFile).toContain('<Badge variant="link" asChild><a href="/docs">');
    expect(pageFile).toContain('data-icon="inline-end"');
  });
});
