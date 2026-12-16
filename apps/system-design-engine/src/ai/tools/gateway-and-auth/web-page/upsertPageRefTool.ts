import { tool } from "@langchain/core/tools";
import { buildPageRefData, generateCanvasId } from "@workspace/canvas";
import { z } from "zod";
import { computeNextTierPosition } from "../../../layout/tierLayout";
import { convexUpsertNode, fetchCanvasElements } from "../../../utils";
import { resolveToolContext, snapshotToCanvasRecords } from "../../shared";
import { readOptionalString } from "../helpers";

/**
 * Create or update a `PageRef` proxy node pointing to an existing `WebPage`.
 */
export const upsertPageRefTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const targetPage = nodes.find((n) => n.id === input.targetPageId && n.type === "webPage");
    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "page_ref")
      : undefined;
    const nodeId = existing?.id || generateCanvasId("pageref");

    const label =
      input.label || readOptionalString(targetPage?.data, "label") || "Page Ref";
    const built = buildPageRefData({
      label,
      targetPageId: input.targetPageId,
      targetPageLabel: readOptionalString(targetPage?.data, "label") || label,
      targetPageSlug: readOptionalString(targetPage?.data, "route"),
      targetPageType: targetPage?.data?.isLayout ? "layout" : "page",
      description: input.description,
    });

    const position =
      existing?.position ||
      computeNextTierPosition(nodes, "page_ref", {
        anchorNodeId: targetPage?.id,
        offsetX: 340,
      });

    await convexUpsertNode(convex, projectId, nodeId, "page_ref", position, built);

    return JSON.stringify({
      ok: true,
      nodeId,
      targetPageId: input.targetPageId,
      inHandle: "page-ref-in",
      outHandle: "ref-out",
    });
  },
  {
    name: "upsert_page_ref",
    description:
      "Create or update a PageRef proxy node pointing to an existing WebPage (used as a clean navigation target or server `sse` / `websocket_emit` / `webrtc_emit` realtime stream receiver via `ref-out` -> `rtc-right-in-<rtcId>`).",
    schema: z.object({
      nodeId: z.string().optional(),
      targetPageId: z.string(),
      label: z.string().optional(),
      description: z.string().optional(),
    }),
  },
);
