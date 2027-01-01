import React from "react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import type { BackendNode } from "@/types/canvas";
import { WebpageStudioWorkspace } from "../WebpageStudioWorkspace";

const mockUpdateNode = vi.fn();
const mockPatchNodeData = vi.fn().mockResolvedValue(undefined);
const mockToastInfo = vi.fn();
const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("convex/react", () => ({
  useQuery: () => [],
  useMutation: () => mockPatchNodeData,
}));

vi.mock("@/lib/stores/backendCanvasStore", () => ({
  useBackendCanvasStore: (
    selector: (s: { updateNode: typeof mockUpdateNode }) => unknown,
  ) => selector({ updateNode: mockUpdateNode }),
}));

vi.mock("sonner", () => ({
  toast: {
    info: (...args: unknown[]) => mockToastInfo(...args),
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
  },
}));

describe("WebpageStudioWorkspace isolated file generation & removal", () => {
  const mockWriteProject = vi.fn();
  const mockDeleteFiles = vi.fn();
  const mockOnFilesSynced = vi.fn();

  beforeEach(() => {
    mockWriteProject.mockReset().mockResolvedValue({
      success: true,
      path: "/tmp/project",
      writtenCount: 2,
      totalCount: 2,
    });
    mockDeleteFiles.mockReset().mockResolvedValue({
      success: true,
      deletedCount: 1,
      errors: [],
    });
    mockOnFilesSynced.mockReset();
    mockToastInfo.mockReset();
    mockToastSuccess.mockReset();
    mockToastError.mockReset();

    Object.defineProperty(window, "electronAPI", {
      configurable: true,
      writable: true,
      value: {
        isElectron: true,
        fs: {
          writeProject: mockWriteProject,
          deleteFiles: mockDeleteFiles,
        },
      },
    });
  });

  afterEach(() => {
    delete window.electronAPI;
  });

  function makeNodes(): { pageNode: BackendNode; webAppNode: BackendNode } {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Web App",
        appSlug: "web-app",
        port: "3000",
      },
    };
    const pageNode: BackendNode = {
      id: "page-1",
      type: "webPage",
      position: { x: 200, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Home",
        sections: [
          {
            id: "sec-1",
            name: "Main Board",
            renderMode: "client",
            loadStrategy: "eager",
            actions: [],
            separateUiAndCode: true,
            componentBindings: [],
          },
        ],
      },
    };
    return { pageNode, webAppNode };
  }

  it("does not render manual Generate Code & UI Files or Remove Generated Files buttons", () => {
    const { pageNode, webAppNode } = makeNodes();
    const { queryByRole } = render(
      <WebpageStudioWorkspace
        projectId="proj-1"
        projectName="Test"
        pageNode={pageNode}
        webAppNode={webAppNode}
        allNodes={[webAppNode, pageNode]}
        allEdges={[]}
        outputDir="D:/mock-workspace"
        onFilesSynced={mockOnFilesSynced}
      />,
    );

    expect(queryByRole("button", { name: /Generate Code & UI Files/i })).toBeNull();
    expect(queryByRole("button", { name: /Remove Generated Files/i })).toBeNull();
  });

  it("inserts a Div container from the quick-insert toolbar", async () => {
    const { pageNode, webAppNode } = makeNodes();
    const { getByTitle, findAllByText } = render(
      <WebpageStudioWorkspace
        projectId="proj-1"
        projectName="Test"
        pageNode={pageNode}
        webAppNode={webAppNode}
        allNodes={[webAppNode, pageNode]}
        allEdges={[]}
        outputDir="D:/mock-workspace"
        onFilesSynced={mockOnFilesSynced}
      />,
    );

    const insertDivBtn = getByTitle("Insert Div");
    fireEvent.click(insertDivBtn);

    const divMatches = await findAllByText("Div");
    expect(divMatches.length).toBeGreaterThan(0);
    expect(mockPatchNodeData).toHaveBeenCalled();
  });

  it("does not render a dotted box on an empty page and keeps sidebar ScrollAreas constrained", () => {
    const { pageNode, webAppNode } = makeNodes();
    const { container } = render(
      <WebpageStudioWorkspace
        projectId="proj-1"
        projectName="Test"
        pageNode={pageNode}
        webAppNode={webAppNode}
        allNodes={[webAppNode, pageNode]}
        allEdges={[]}
        outputDir="D:/mock-workspace"
        onFilesSynced={mockOnFilesSynced}
      />,
    );

    const artboard = container.querySelector('[data-studio-artboard="single-desktop"]');
    expect(artboard).not.toBeNull();
    expect(artboard!.querySelector(".border-dashed")).toBeNull();

    const scrollAreas = Array.from(
      container.querySelectorAll('[data-slot="scroll-area"]'),
    );
    expect(scrollAreas.length).toBeGreaterThanOrEqual(2);
    for (const sa of scrollAreas) {
      expect(sa.className).toContain("overflow-hidden");
      expect(sa.className).toContain("min-h-0");
    }
  });
});
