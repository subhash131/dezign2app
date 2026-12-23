import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import {
  flattenStudioTreeToRecords,
  type StudioFrameNode,
  type StudioNodeRecord,
} from "@workspace/canvas";
import type { BackendNode } from "@/types/canvas";
import { WebpageStudioWorkspace } from "../WebpageStudioWorkspace";

const mockSyncPageStudioNodes = vi.fn().mockResolvedValue(undefined);
const mockPatchNodeData = vi.fn().mockResolvedValue(undefined);
const mockUpdateNode = vi.fn();

let mockDbStudioDocs: Array<Record<string, unknown>> = [];
let mockDbStudioNodes: StudioNodeRecord[] = [];

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("convex/react", () => ({
  useQuery: (queryRef: unknown) => {
    const name = String(queryRef);
    if (name.includes("getStudioDocumentsByProject")) {
      return mockDbStudioDocs;
    }
    if (name.includes("getStudioNodesByProject")) {
      return mockDbStudioNodes;
    }
    return [];
  },
  useMutation: (mutationRef: unknown) => {
    const name = String(mutationRef);
    if (name.includes("patchNodeData")) {
      return mockPatchNodeData;
    }
    return mockSyncPageStudioNodes;
  },
}));

vi.mock("@workspace/backend/_generated/api", () => ({
  api: {
    canvas: {
      getStudioDocumentsByProject: "canvas:getStudioDocumentsByProject",
      getStudioNodesByProject: "canvas:getStudioNodesByProject",
      upsertStudioDocument: "canvas:upsertStudioDocument",
      syncPageStudioNodes: "canvas:syncPageStudioNodes",
      patchNodeData: "canvas:patchNodeData",
    },
  },
}));

vi.mock("@/lib/stores/backendCanvasStore", () => ({
  useBackendCanvasStore: Object.assign(
    (selector: (s: { endpoints: unknown[]; events: unknown[]; updateNode: typeof mockUpdateNode }) => unknown) =>
      selector({ endpoints: [], events: [], updateNode: mockUpdateNode }),
    {
      getState: () => ({
        nodes: [],
        endpoints: [],
        events: [],
        updateNode: mockUpdateNode,
      }),
    },
  ),
}));

vi.mock("sonner", () => ({
  toast: {
    info: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}));

describe("WebpageStudioWorkspace AI Studio sync race protection", () => {
  beforeEach(() => {
    mockSyncPageStudioNodes.mockClear();
    mockPatchNodeData.mockClear();
    mockUpdateNode.mockClear();
    mockDbStudioDocs = [];
    mockDbStudioNodes = [];
  });

  it("does not overwrite AI stack-v updates back to stack-h when sectionsProjectedFromStudioAt matches sectionsUpdatedAt", () => {
    const futureTs = Date.now() + 60_000_000;
    const serverUpdatedAt = Date.now() - 60_000;

    const studioRoot: StudioFrameNode = {
      id: "root-page-signup",
      nodeType: "frame",
      name: "/signup",
      label: "/signup",
      layout: { position: "relative", widthMode: "fill", heightMode: "fill" },
      frameLayout: { display: "stack-v", gap: 16 },
      children: [
        {
          id: "row-sec-1-btn-1",
          nodeType: "frame",
          name: "Row",
          label: "Row",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: { display: "stack-v", gap: 12 },
          children: [
            {
              id: "btn-1",
              nodeType: "component",
              name: "SignUp",
              label: "SignUp",
              componentType: "button",
              layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            },
          ],
        },
      ],
    };

    mockDbStudioDocs = [
      {
        nodeId: "page-signup",
        docType: "page",
        studioSchemaVersion: 2,
        rootNodeId: studioRoot.id,
        updatedAt: serverUpdatedAt,
      },
    ];
    mockDbStudioNodes = flattenStudioTreeToRecords("page-signup", studioRoot);

    const pageNode: BackendNode = {
      id: "page-signup",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "/signup",
        metadata: {
          sectionsUpdatedAt: futureTs,
          sectionsProjectedFromStudioAt: futureTs,
        },
        sections: [
          {
            id: "sec-1",
            name: "Main",
            renderMode: "client",
            loadStrategy: "eager",
            actions: [],
            componentBindings: [
              {
                id: "btn-1",
                name: "SignUp",
                label: "SignUp",
                componentType: "button",
              },
            ],
          },
        ],
      },
    };

    const { container } = render(
      <WebpageStudioWorkspace
        projectId="proj-1"
        projectName="Test"
        pageNode={pageNode}
        webAppNode={null}
        allNodes={[pageNode]}
        allEdges={[]}
        outputDir=""
      />,
    );

    expect(mockSyncPageStudioNodes).not.toHaveBeenCalled();
    const rowEl = container.querySelector('[data-node-id="row-sec-1-btn-1"]') as HTMLElement;
    expect(rowEl).toBeTruthy();
    expect(rowEl.style.flexDirection).toBe("column");
  });

  it("renders updated DB tree when externalStudioSyncVersion increments", () => {
    const initialRoot: StudioFrameNode = {
      id: "root-page-signup",
      nodeType: "frame",
      name: "/signup",
      label: "/signup",
      layout: { position: "relative", widthMode: "fill", heightMode: "fill" },
      frameLayout: { display: "stack-v", gap: 16 },
      children: [
        {
          id: "row-1",
          nodeType: "frame",
          name: "Row",
          label: "Row",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: { display: "stack-h", gap: 12 },
          children: [],
        },
      ],
    };

    mockDbStudioDocs = [
      {
        nodeId: "page-signup",
        docType: "page",
        studioSchemaVersion: 2,
        rootNodeId: initialRoot.id,
        updatedAt: 1000,
      },
    ];
    mockDbStudioNodes = flattenStudioTreeToRecords("page-signup", initialRoot);

    const pageNode: BackendNode = {
      id: "page-signup",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "/signup", sections: [] },
    };

    const { container, rerender } = render(
      <WebpageStudioWorkspace
        projectId="proj-1"
        projectName="Test"
        pageNode={pageNode}
        webAppNode={null}
        allNodes={[pageNode]}
        allEdges={[]}
        outputDir=""
        externalStudioSyncVersion={0}
      />,
    );

    const rowBefore = container.querySelector('[data-node-id="row-1"]') as HTMLElement;
    expect(rowBefore.style.flexDirection).toBe("row");

    const updatedRoot: StudioFrameNode = {
      ...initialRoot,
      children: [
        {
          ...(initialRoot.children[0] as StudioFrameNode),
          frameLayout: { display: "stack-v", gap: 12 },
        },
      ],
    };
    mockDbStudioDocs = [
      {
        nodeId: "page-signup",
        docType: "page",
        studioSchemaVersion: 2,
        rootNodeId: updatedRoot.id,
        updatedAt: 2000,
      },
    ];
    mockDbStudioNodes = flattenStudioTreeToRecords("page-signup", updatedRoot);

    rerender(
      <WebpageStudioWorkspace
        projectId="proj-1"
        projectName="Test"
        pageNode={pageNode}
        webAppNode={null}
        allNodes={[pageNode]}
        allEdges={[]}
        outputDir=""
        externalStudioSyncVersion={1}
      />,
    );

    const rowAfter = container.querySelector('[data-node-id="row-1"]') as HTMLElement;
    expect(rowAfter.style.flexDirection).toBe("column");
  });
});
