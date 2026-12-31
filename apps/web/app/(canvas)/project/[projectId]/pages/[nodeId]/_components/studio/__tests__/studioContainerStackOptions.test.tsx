import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
  type StudioChildrenSlotNode,
  type StudioComponentNode,
  type StudioNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioRightInspector } from "../StudioRightInspector";
import { StudioNodeRenderer } from "../StudioNodeRenderer";

function renderInspector(
  node: StudioNode,
  onUpdateNode = vi.fn(),
) {
  const root = buildDefaultPageStudioRoot("Page", false);
  const utils = render(
    <StudioRightInspector
      selectedNode={node}
      studioRoot={root}
      isRootNode={false}
      viewport="desktop"
      sections={[]}
      onUpdateNode={onUpdateNode}
      onDeleteNode={vi.fn()}
      onDuplicateNode={vi.fn()}
      onWrapInFrame={vi.fn()}
      onUnwrapFrame={vi.fn()}
      onOpenOverlayArtboard={vi.fn()}
      onSaveAsCustomComponent={vi.fn()}
    />,
  );
  return { ...utils, onUpdateNode };
}

describe("Container & div element Stack options in StudioRightInspector", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    Element.prototype.scrollTo = vi.fn();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders AlignmentStrip and full Layout (Stack/Grid/Free, Direction, Gap, Padding, HTML Tag, Next.js Boundary) for container components like chat", () => {
    const chatNode = buildDefaultStudioNode({
      id: "chat-1",
      name: "AI Chat",
      componentType: "chat",
    }) as StudioComponentNode;

    const { onUpdateNode } = renderInspector(chatNode);

    // AlignmentStrip buttons should be present
    expect(screen.getByRole("button", { name: "Align Top (Justify Start)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Space Between (Vertical)" })).toBeInTheDocument();

    // Layout section controls should be present
    expect(screen.getByText("Layout")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stack" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Grid" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Free" })).toBeInTheDocument();
    expect(screen.getByTitle("Horizontal Row")).toBeInTheDocument();
    expect(screen.getByTitle("Vertical Column")).toBeInTheDocument();
    expect(screen.getByText("Gap (px)")).toBeInTheDocument();
    expect(screen.getByText("HTML Tag")).toBeInTheDocument();
    expect(screen.getByText("Next.js Boundary")).toBeInTheDocument();

    // Only one Padding (T / R / B / L px) control (not duplicated in Appearance)
    expect(screen.getAllByText("Padding (T / R / B / L px)")).toHaveLength(1);

    // Switching direction to Horizontal Row updates both chat.frameLayout and slots.content.frameLayout
    fireEvent.click(screen.getByTitle("Horizontal Row"));
    expect(onUpdateNode).toHaveBeenCalledWith(
      "chat-1",
      expect.objectContaining({
        frameLayout: expect.objectContaining({
          display: "stack-h",
        }),
        slots: expect.objectContaining({
          content: expect.objectContaining({
            frameLayout: expect.objectContaining({
              display: "stack-h",
            }),
          }),
        }),
      }),
    );

    // Updating padding top updates chat.frameLayout.padding
    const paddingTopInput = screen.getByLabelText("Padding top");
    fireEvent.change(paddingTopInput, { target: { value: "20" } });
    fireEvent.blur(paddingTopInput);
    expect(onUpdateNode).toHaveBeenCalledWith(
      "chat-1",
      expect.objectContaining({
        frameLayout: expect.objectContaining({
          padding: expect.objectContaining({ top: 20 }),
        }),
      }),
    );

    // Toggling Next.js Boundary sets renderMode
    fireEvent.click(screen.getByRole("button", { name: "Server" }));
    expect(onUpdateNode).toHaveBeenCalledWith("chat-1", {
      renderMode: "client",
    });
  });

  it("renders Stack options and AlignmentStrip for children-slot nodes", () => {
    const slotNode = buildDefaultStudioNode({
      id: "children-1",
      name: "{children}",
      componentType: "children-slot",
    }) as StudioChildrenSlotNode;

    const { onUpdateNode } = renderInspector(slotNode);

    expect(screen.getByRole("button", { name: "Align Top (Justify Start)" })).toBeInTheDocument();
    expect(screen.getByText("Layout")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Grid" })).toBeInTheDocument();
    expect(screen.getAllByText("Padding (T / R / B / L px)")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Grid" }));
    expect(onUpdateNode).toHaveBeenCalledWith(
      "children-1",
      expect.objectContaining({
        frameLayout: expect.objectContaining({
          display: "grid",
        }),
      }),
    );
  });

  it("does not show Stack Layout section on leaf components like button", () => {
    const btnNode = buildDefaultStudioNode({
      id: "btn-leaf",
      name: "Submit",
      componentType: "button",
    }) as StudioComponentNode;

    renderInspector(btnNode);

    expect(screen.queryByRole("button", { name: "Align Top (Justify Start)" })).not.toBeInTheDocument();
    expect(screen.queryByText("HTML Tag")).not.toBeInTheDocument();
    expect(screen.getAllByText("Padding (T / R / B / L px)")).toHaveLength(1);
  });

  it("applies component frameLayout in StudioNodeRenderer and compiles frameLayout + htmlTag to CSS/TSX", () => {
    const chatNode = buildDefaultStudioNode({
      id: "chat-compiled",
      name: "AI Chat",
      componentType: "chat",
    }) as StudioComponentNode;
    chatNode.frameLayout = {
      display: "stack-h",
      gap: 16,
      wrap: true,
      padding: { top: 12, right: 16, bottom: 12, left: 16 },
      alignItems: "center",
      justifyContent: "between",
    };
    chatNode.htmlTag = "section";

    const { container } = render(
      <StudioNodeRenderer
        node={chatNode}
        viewport="desktop"
        selectedNodeId={null}
        hoveredNodeId={null}
        readOnly={false}
        devicePreview={false}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    const wrapper = container.querySelector('[data-node-id="chat-compiled"]') as HTMLElement;
    expect(wrapper.style.display).toBe("flex");
    expect(wrapper.style.flexDirection).toBe("row");
    expect(wrapper.style.flexWrap).toBe("wrap");
    expect(wrapper.style.gap).toBe("16px");
    expect(wrapper.style.padding).toBe("12px 16px");
    expect(wrapper.style.alignItems).toBe("center");
    expect(wrapper.style.justifyContent).toBe("space-between");

    let root = buildDefaultPageStudioRoot("ChatPage", false);
    root = insertStudioNode(root, root.id, chatNode);
    const files = compileStudioTreeToFiles({
      rootFrame: root,
      outputDir: "app/chat",
      compName: "ChatPage",
    });

    const css = files.find((f) => f.filename.endsWith(".module.css"))?.content ?? "";
    const tsx = files.find((f) => f.filename.endsWith(".tsx"))?.content ?? "";

    expect(css).toContain("flex-direction: row;");
    expect(css).toContain("gap: 16px;");
    expect(css).toContain("padding: 12px 16px 12px 16px;");
    expect(tsx).toContain("<section className={styles.node_chat_compiled}");
  });

  it("allows searching and switching to a different component in StudioRightInspector", () => {
    const btnNode = buildDefaultStudioNode({
      id: "btn-switch",
      name: "Button",
      componentType: "button",
    }) as StudioComponentNode;
    const onChangeComponentType = vi.fn();
    const root = buildDefaultPageStudioRoot("Page", false);

    render(
      <StudioRightInspector
        selectedNode={btnNode}
        studioRoot={root}
        isRootNode={false}
        viewport="desktop"
        sections={[]}
        customComponents={[
          {
            id: "custom-card-1",
            name: "Metric Tile",
            mode: "prefab",
            defaultGrid: { colSpan: 4, rowSpan: 2 },
          },
        ]}
        onUpdateNode={vi.fn()}
        onChangeComponentType={onChangeComponentType}
        onDeleteNode={vi.fn()}
        onDuplicateNode={vi.fn()}
        onWrapInFrame={vi.fn()}
        onUnwrapFrame={vi.fn()}
        onOpenOverlayArtboard={vi.fn()}
        onSaveAsCustomComponent={vi.fn()}
      />,
    );

    const switcherBtn = screen.getByRole("combobox", { name: "Change component" });
    fireEvent.click(switcherBtn);

    const searchInput = screen.getByPlaceholderText("Search components...");
    fireEvent.change(searchInput, { target: { value: "badge" } });

    const badgeOption = screen.getByRole("button", { name: /Badge/i });
    fireEvent.click(badgeOption);

    expect(onChangeComponentType).toHaveBeenCalledWith("btn-switch", "badge", undefined);

    // Custom components are also selectable
    fireEvent.click(screen.getByRole("combobox", { name: "Change component" }));
    fireEvent.change(screen.getByPlaceholderText("Search components..."), {
      target: { value: "Metric Tile" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Metric Tile/i }));

    expect(onChangeComponentType).toHaveBeenCalledWith(
      "btn-switch",
      "custom",
      expect.objectContaining({ id: "custom-card-1", name: "Metric Tile" }),
    );
  });

  it("hides component switcher for root frames and children-slot nodes", () => {
    const root = buildDefaultPageStudioRoot("Root", true);
    const { rerender } = render(
      <StudioRightInspector
        selectedNode={root}
        studioRoot={root}
        isRootNode={true}
        viewport="desktop"
        sections={[]}
        onUpdateNode={vi.fn()}
        onDeleteNode={vi.fn()}
        onDuplicateNode={vi.fn()}
        onWrapInFrame={vi.fn()}
        onUnwrapFrame={vi.fn()}
        onOpenOverlayArtboard={vi.fn()}
        onSaveAsCustomComponent={vi.fn()}
      />,
    );
    expect(screen.queryByRole("combobox", { name: "Change component" })).not.toBeInTheDocument();

    const slotNode = root.children[0]!;
    rerender(
      <StudioRightInspector
        selectedNode={slotNode}
        studioRoot={root}
        isRootNode={false}
        viewport="desktop"
        sections={[]}
        onUpdateNode={vi.fn()}
        onDeleteNode={vi.fn()}
        onDuplicateNode={vi.fn()}
        onWrapInFrame={vi.fn()}
        onUnwrapFrame={vi.fn()}
        onOpenOverlayArtboard={vi.fn()}
        onSaveAsCustomComponent={vi.fn()}
      />,
    );
    expect(screen.queryByRole("combobox", { name: "Change component" })).not.toBeInTheDocument();
  });
});
