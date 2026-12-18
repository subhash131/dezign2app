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

describe("Questionnaire Studio primitive & compiler", () => {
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

  it("builds default composable Questionnaire tree, renders parts, and supports selection", () => {
    const built = buildDefaultStudioNode({
      id: "q-1",
      name: "Questionnaire",
      componentType: "questionnaire",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }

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

    const qEl = container.querySelector('[data-slot="questionnaire"]');
    expect(qEl).toBeTruthy();
    if (!(qEl instanceof HTMLElement)) {
      throw new Error("Expected HTMLElement");
    }
    expect(container.textContent).toContain("Step 1 of 2");
    expect(container.textContent).toContain("What should we prototype next?");
    expect(container.textContent).toContain("Delegation");
    expect(container.textContent).toContain("Previous");
    expect(container.textContent).toContain("Next");

    fireEvent.click(qEl);
    expect(onSelectNode).toHaveBeenCalledWith("q-1");
  });

  it("validates required step, advances on choice selection, and submits in devicePreview", () => {
    const built = buildDefaultStudioNode({
      id: "q-2",
      name: "Questionnaire",
      componentType: "questionnaire",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }

    const { container, getByText } = render(
      <StudioNodeRenderer
        node={built}
        viewport="desktop"
        selectedNodeId={null}
        hoveredNodeId={null}
        readOnly={false}
        devicePreview={true}
        showInlineSelection={false}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    // Required step 1 should show error when clicking Next with no answer
    fireEvent.click(getByText("Next"));
    expect(container.querySelector('[data-slot="questionnaire-error"]')?.textContent).toContain(
      "Please select an option.",
    );

    // Select a choice and advance to step 2
    fireEvent.click(getByText("Delegation"));
    fireEvent.click(getByText("Next"));
    expect(container.textContent).toContain("Step 2 of 2");
    expect(container.textContent).toContain("How much detail should it include?");

    // Submit on final step
    fireEvent.click(getByText("Submit"));
    expect(container.textContent).toContain("Submitted");
  });

  it("compiles Questionnaire and all sub-parts to Next.js JSX", () => {
    const built = buildDefaultStudioNode({
      id: "q-3",
      name: "Questionnaire",
      componentType: "questionnaire",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }
    built.propMappings = { shortcuts: true };

    const root = buildDefaultPageStudioRoot("QuestionnaireTest");
    const updatedRoot = insertStudioNode(root, root.id, built);
    if (updatedRoot.nodeType !== "frame") {
      throw new Error("Expected frame root");
    }

    const files = compileStudioTreeToFiles({
      rootFrame: updatedRoot,
      outputDir: "app/questionnaire-test",
      compName: "QuestionnaireTestPage",
    });
    const uiCode = files.map((f) => f.content).join("\n");
    expect(uiCode).toContain("@workspace/ui/components/questionnaire");
    expect(uiCode).toContain("<Questionnaire shortcuts>");
    expect(uiCode).toContain("<QuestionnaireProgress />");
    expect(uiCode).toContain('<QuestionnaireItem name="direction" required>');
    expect(uiCode).toContain("<QuestionnaireTitle>");
    expect(uiCode).toContain("<QuestionnaireDescription>");
    expect(uiCode).toContain("<QuestionnaireChoices>");
    expect(uiCode).toContain('<QuestionnaireChoice value="delegation">');
    expect(uiCode).toContain("<QuestionnaireInput");
    expect(uiCode).toContain("<QuestionnaireError />");
    expect(uiCode).toContain("<QuestionnaireActions>");
    expect(uiCode).toContain("<QuestionnairePrevious />");
    expect(uiCode).toContain("<QuestionnaireSkip />");
    expect(uiCode).toContain("<QuestionnaireNext />");
    expect(uiCode).toContain("<QuestionnaireSubmit />");
  });
});
