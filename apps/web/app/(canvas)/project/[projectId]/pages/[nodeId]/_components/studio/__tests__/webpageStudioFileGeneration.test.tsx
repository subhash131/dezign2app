import React from "react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, waitFor } from "@testing-library/react";
import type { BackendNode } from "@/types/canvas";
import {
  STUDIO_GENERATED_DIR,
  WebpageStudioWorkspace,
} from "../WebpageStudioWorkspace";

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
    delete (window as unknown as { electronAPI?: unknown }).electronAPI;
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

  it("writes generated files only inside the isolated studio directory so the build is unaffected", async () => {
    const { pageNode, webAppNode } = makeNodes();
    const { getByRole } = render(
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

    const generateBtn = getByRole("button", { name: /Generate Code & UI Files/i });
    fireEvent.click(generateBtn);

    await waitFor(() => {
      expect(mockWriteProject).toHaveBeenCalledTimes(1);
    });

    const [dir, files, options] = mockWriteProject.mock.calls[0]!;
    expect(dir).toBe("D:/mock-workspace");
    expect(options).toEqual({ cleanStale: false });
    expect(files.length).toBeGreaterThan(0);

    for (const file of files as Array<{ filename: string }>) {
      expect(file.filename.startsWith(`${STUDIO_GENERATED_DIR}/`)).toBe(true);
      expect(file.filename.startsWith("apps/")).toBe(false);
      expect(file.filename.startsWith("packages/")).toBe(false);
    }

    expect(mockOnFilesSynced).toHaveBeenCalledTimes(1);
    expect(mockToastSuccess).toHaveBeenCalledTimes(1);
  });

  it("removes generated files when clicking Remove Generated Files", async () => {
    const { pageNode, webAppNode } = makeNodes();
    const { getByRole } = render(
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

    const removeBtn = getByRole("button", { name: /Remove Generated Files/i });
    fireEvent.click(removeBtn);

    await waitFor(() => {
      expect(mockDeleteFiles).toHaveBeenCalledTimes(1);
    });

    expect(mockDeleteFiles).toHaveBeenCalledWith("D:/mock-workspace", [
      STUDIO_GENERATED_DIR,
    ]);
    expect(mockOnFilesSynced).toHaveBeenCalledTimes(1);
    expect(mockToastSuccess).toHaveBeenCalledTimes(1);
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
