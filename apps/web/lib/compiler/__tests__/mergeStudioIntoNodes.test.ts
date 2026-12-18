import { describe, expect, it } from "vitest";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  flattenStudioTreeToRecords,
} from "@workspace/canvas";
import { compileMonorepo } from "@/lib/compiler";
import { buildStudioDocsMap, mergeStudioDocumentsIntoNodes } from "@/lib/compiler/mergeStudioIntoNodes";
import type { BackendEdge, BackendNode } from "@/types/canvas";

describe("mergeStudioIntoNodes + compileMonorepo", () => {
  it("hydrates studioNodes and compiles StudioPageView into apps/<appSlug>/", () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "My App", appSlug: "my-app" },
    };
    const pageNode: BackendNode = {
      id: "page-1",
      type: "webPage",
      position: { x: 200, y: 0 },
      fractionalIndex: "a1",
      data: { label: "Home", route: "/" },
    };
    const edges: BackendEdge[] = [
      {
        id: "edge-1",
        source: "webapp-1",
        target: "page-1",
        type: "uses" as BackendEdge["type"],
        fractionalIndex: "a0",
      },
    ];

    const root = buildDefaultPageStudioRoot("Home", false);
    const textNode = buildDefaultStudioNode({
      id: "txt-1",
      name: "Hello from Studio Canvas",
      componentType: "text",
    });
    root.children.push(textNode);

    const studioRows = flattenStudioTreeToRecords("page-1", root);
    const docsMap = buildStudioDocsMap(
      [{ nodeId: "page-1", docType: "page", studioSchemaVersion: 2 }],
      studioRows,
    );
    const mergedNodes = mergeStudioDocumentsIntoNodes([webAppNode, pageNode], docsMap);

    const result = compileMonorepo(mergedNodes, [], [], edges, [], "Test Monorepo");
    const studioViewFile = result.files.find(
      (f) => f.filename.startsWith("apps/my-app/") && f.filename.endsWith("StudioPageView.tsx"),
    );

    expect(studioViewFile).toBeDefined();
    expect(studioViewFile?.content).toContain("Hello from Studio Canvas");
  });
});
