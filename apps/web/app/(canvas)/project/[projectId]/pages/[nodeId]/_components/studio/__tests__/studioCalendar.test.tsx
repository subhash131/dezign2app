import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioNodeRenderer } from "../StudioNodeRenderer";
import { InspectorStyleTab } from "../inspector/InspectorStyleTab";

describe("Calendar Studio primitive & compiler", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders Calendar with captionLayout, showWeekNumber, outside days, and selection", () => {
    const built = buildDefaultStudioNode({
      id: "cal-1",
      name: "Calendar",
      componentType: "calendar",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }
    built.propMappings = {
      calendarMode: "range",
      captionLayout: "dropdown",
      showWeekNumber: true,
      showOutsideDays: true,
      buttonVariant: "outline",
    };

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

    const calEl = container.querySelector('[data-slot="calendar"]');
    expect(calEl).toBeTruthy();
    if (!(calEl instanceof HTMLElement)) {
      throw new Error("Expected HTMLElement");
    }
    expect(container.textContent).toContain("Dec");
    expect(container.textContent).toContain("2026");
    expect(container.textContent).toContain("49");
    expect(container.textContent).toContain("29");

    fireEvent.click(calEl);
    expect(onSelectNode).toHaveBeenCalledWith("cal-1");
  });

  it("hides outside days when showOutsideDays is false and compiles Calendar props", () => {
    const built = buildDefaultStudioNode({
      id: "cal-2",
      name: "Calendar",
      componentType: "calendar",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }
    built.propMappings = {
      calendarMode: "multiple",
      captionLayout: "dropdown-months",
      showWeekNumber: true,
      showOutsideDays: false,
      buttonVariant: "secondary",
      disabled: true,
    };

    const { container } = render(
      <StudioNodeRenderer
        node={built}
        viewport="desktop"
        selectedNodeId={null}
        hoveredNodeId={null}
        readOnly={false}
        devicePreview={false}
        showInlineSelection={false}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    const calEl = container.querySelector('[data-slot="calendar"]');
    expect(calEl?.getAttribute("aria-disabled")).toBe("true");
    // Leading outside day "29" should not be rendered when showOutsideDays is false
    expect(container.textContent).not.toContain("29");

    const root = buildDefaultPageStudioRoot("CalendarTest");
    const updatedRoot = insertStudioNode(root, root.id, built);
    if (updatedRoot.nodeType !== "frame") {
      throw new Error("Expected frame root");
    }
    const files = compileStudioTreeToFiles({
      rootFrame: updatedRoot,
      outputDir: "app/calendar-test",
      compName: "CalendarTestPage",
    });
    const uiCode = files.map((f) => f.content).join("\n");
    expect(uiCode).toContain("@workspace/ui/components/calendar");
    expect(uiCode).toContain('mode="multiple"');
    expect(uiCode).toContain('captionLayout="dropdown-months"');
    expect(uiCode).toContain("showWeekNumber");
    expect(uiCode).toContain("showOutsideDays={false}");
    expect(uiCode).toContain('buttonVariant="secondary"');
    expect(uiCode).toContain("disabled");
  });

  it("renders Calendar configuration controls directly in InspectorStyleTab", () => {
    const built = buildDefaultStudioNode({
      id: "cal-3",
      name: "Calendar",
      componentType: "calendar",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }

    const onUpdateNode = vi.fn();
    const { container, getByText } = render(
      <InspectorStyleTab
        selectedNode={built}
        isRootNode={false}
        isSidebarNode={false}
        effectiveBox={{ position: "relative", widthMode: "hug", heightMode: "hug" }}
        style={{}}
        allStateObjects={[]}
        appRouterEntries={[]}
        onSwitchToDataTab={vi.fn()}
        onUpdateNode={onUpdateNode}
        onPatchLayout={vi.fn()}
        onPatchStyle={vi.fn()}
        onWrapInFrame={vi.fn()}
        onUnwrapFrame={vi.fn()}
        onOpenOverlayArtboard={vi.fn()}
        onSaveAsCustomComponent={vi.fn()}
      />,
    );

    expect(container.textContent).toContain("Selection Mode");
    expect(container.textContent).toContain("Caption Layout");
    expect(container.textContent).toContain("Nav Button Variant");
    expect(container.textContent).toContain("Show Week Numbers");
    expect(container.textContent).toContain("Show Outside Days");

    fireEvent.click(getByText("Range"));
    expect(onUpdateNode).toHaveBeenCalledWith(
      "cal-3",
      expect.objectContaining({
        propMappings: expect.objectContaining({ calendarMode: "range" }),
      }),
    );
  });

  it("renders Date Picker (button & input variants), Style tab controls, and compiles Popover+Calendar", () => {
    const built = buildDefaultStudioNode({
      id: "dp-1",
      name: "Date Picker",
      componentType: "date-picker",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }
    built.propMappings = {
      placeholder: "Select birth date",
      datePickerVariant: "input",
      dateFormat: "yyyy-MM-dd",
      calendarMode: "single",
      captionLayout: "dropdown",
      showWeekNumber: true,
    };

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
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    const dpEl = container.querySelector('[data-slot="date-picker"]');
    expect(dpEl).toBeTruthy();
    const inputEl = container.querySelector("input");
    expect(inputEl?.getAttribute("placeholder")).toBe("Select birth date");

    const { container: styleContainer } = render(
      <InspectorStyleTab
        selectedNode={built}
        isRootNode={false}
        isSidebarNode={false}
        effectiveBox={{ position: "relative", widthMode: "fill", heightMode: "hug" }}
        style={{}}
        allStateObjects={[]}
        appRouterEntries={[]}
        onSwitchToDataTab={vi.fn()}
        onUpdateNode={vi.fn()}
        onPatchLayout={vi.fn()}
        onPatchStyle={vi.fn()}
        onWrapInFrame={vi.fn()}
        onUnwrapFrame={vi.fn()}
        onOpenOverlayArtboard={vi.fn()}
        onSaveAsCustomComponent={vi.fn()}
      />,
    );
    expect(styleContainer.textContent).toContain("Trigger Style");
    expect(styleContainer.textContent).toContain("Date Format");
    expect(styleContainer.textContent).toContain("Selection Mode");

    const root = buildDefaultPageStudioRoot("DatePickerTest");
    const updatedRoot = insertStudioNode(root, root.id, built);
    if (updatedRoot.nodeType !== "frame") {
      throw new Error("Expected frame root");
    }
    const files = compileStudioTreeToFiles({
      rootFrame: updatedRoot,
      outputDir: "app/date-picker-test",
      compName: "DatePickerTestPage",
    });
    const uiCode = files.map((f) => f.content).join("\n");
    expect(uiCode).toContain("@workspace/ui/components/popover");
    expect(uiCode).toContain("@workspace/ui/components/calendar");
    expect(uiCode).toContain("date-fns");
    expect(uiCode).toContain("<Popover>");
    expect(uiCode).toContain('captionLayout="dropdown"');
    expect(uiCode).toContain("showWeekNumber");
  });

  it("opens and closes Date Picker calendar popover when clicked in edit mode", () => {
    const built = buildDefaultStudioNode({
      id: "dp-edit",
      name: "Date Picker",
      componentType: "date-picker",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }

    const onSelectNode = vi.fn();
    const { container } = render(
      <StudioNodeRenderer
        node={built}
        viewport="desktop"
        selectedNodeId={null}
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

    expect(container.querySelector('[data-slot="date-picker-content"]')).toBeNull();

    const dpEl = container.querySelector('[data-slot="date-picker"]');
    expect(dpEl).toBeTruthy();
    fireEvent.click(dpEl!);
    expect(onSelectNode).toHaveBeenCalledWith("dp-edit");
    expect(container.querySelector('[data-slot="date-picker-content"]')).toBeTruthy();

    fireEvent.click(dpEl!);
    expect(container.querySelector('[data-slot="date-picker-content"]')).toBeNull();
  });
});
