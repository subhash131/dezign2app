import { tool } from "@langchain/core/tools";
import { logger } from "@workspace/logger";
import { z } from "zod";
import {
  convexRemoveEdge,
  convexRemoveNode,
  fetchCanvasElements,
} from "../../../utils";
import { patchWebPageSectionsWithStudioSync } from "./studioHelpers";
import { resolveToolContext, snapshotToCanvasRecords } from "../../shared";
import { isPlainObject, readPlainObjectArray } from "../helpers";
import {
  findSectionAndActionInPage,
  hydrateTargetWebPageNode,
  readLatestHumanTextFromState,
  resolveTargetWebPage,
} from "./sectionHelpers";
import { pickNonEmptyString, stripNullishFields } from "./sectionInputNormalization";

const ACTION_HANDLE_PREFIXES = [
  "events-",
  "event-in-",
  "pageload-in-",
  "mount-in-",
  "onmount-in-",
  "unmount-in-",
  "interval-in-",
  "effect-in-",
  "sse-in-",
  "websocket-in-",
  "ws-in-",
  "webrtc-in-",
  "action-in-",
  "rtc-out-",
  "rtc-in-",
] as const;

function matchesActionHandle(handle: string | null | undefined, actionId: string): boolean {
  if (!handle || !actionId) return false;
  return ACTION_HANDLE_PREFIXES.some((prefix) => handle === `${prefix}${actionId}`);
}

function normalizeRemoveWebPageActionInput(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next = stripNullishFields(raw);

  const pageRef = pickNonEmptyString(
    next.webPageNodeId,
    next.pageId,
    next.nodeId,
    next.webPageId,
  );
  if (pageRef) next.webPageNodeId = pageRef;

  const sectionId = pickNonEmptyString(next.sectionId, next.secId);
  if (sectionId) next.sectionId = sectionId;

  const actionId = pickNonEmptyString(next.actionId, next.actId, next.id);
  if (actionId) next.actionId = actionId;

  const actionName = pickNonEmptyString(next.actionName, next.name, next.title);
  if (actionName) next.actionName = actionName;

  return next;
}

const removeWebPageActionSchema = z.object({
  webPageNodeId: z
    .string()
    .describe("Existing WebPage node ID, label, or route (e.g. 'demo-page' or 'page-...')"),
  sectionId: z
    .string()
    .optional()
    .describe("Optional sectionId (`secId`); omit to search all sections on the WebPage"),
  sectionName: z
    .string()
    .optional()
    .describe("Optional section name (e.g. 'Main Content')"),
  actionId: z
    .string()
    .optional()
    .describe("Exact action ID to delete (e.g. 'act_...')"),
  actionName: z
    .string()
    .optional()
    .describe("Action name to delete (e.g. 'demo-action')"),
  removeBoundComponents: z
    .boolean()
    .default(true)
    .describe("Also remove UI componentBindings in the section bound to this action (default true)"),
});

const RENAME_ONLY_PHRASE_RE =
  /\b(?:rename|change\s+(?:the\s+)?(?:action\s+)?name)\b/i;
const DELETE_ACTION_PHRASE_RE = /\b(?:delete|remove|drop)\b/i;

export function checkRemoveWebPageActionGuard(state: unknown): string | null {
  const humanText = readLatestHumanTextFromState(state);
  if (
    humanText &&
    RENAME_ONLY_PHRASE_RE.test(humanText) &&
    !DELETE_ACTION_PHRASE_RE.test(humanText)
  ) {
    return "Blocked: the user asked to rename an existing action, not remove it. Call `rename_web_page_action` instead so its `actionId`, `actionSteps`, `componentBindings`, and connected edges are preserved.";
  }
  return null;
}

/**
 * Safely deletes a single action (plus its incident action edges, orphaned `page_ref`
 * nodes, and optionally bound `componentBindings`) from a WebPage section WITHOUT
 * deleting the WebPage node or section itself.
 */
export const removeWebPageActionTool = tool(
  async (input, config) => {
    if (!input.actionId && !input.actionName) {
      return JSON.stringify({
        ok: false,
        error: "missing_action_target",
        message: "Provide `actionId` or `actionName` to specify which action to remove.",
      });
    }

    const { state, projectId, convex } = resolveToolContext(config);
    const renameGuardError = checkRemoveWebPageActionGuard(state);
    if (renameGuardError) {
      return JSON.stringify({
        ok: false,
        error: "cannot_remove_action_on_rename",
        message: renameGuardError,
      });
    }
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);

    const webPages = nodes.filter((n) => n.type === "webPage");
    const page = await hydrateTargetWebPageNode({
      convex,
      projectId,
      nodes,
      page: resolveTargetWebPage(webPages, input.webPageNodeId),
    });
    if (!page) {
      const available = webPages
        .slice(0, 12)
        .map((n) => `${n.id} (${String(n.data?.label || n.data?.route || "Page")})`)
        .join(", ");
      return JSON.stringify({
        ok: false,
        error: "webpage_not_found",
        message: `WebPage "${input.webPageNodeId}" not found.${available ? ` Available webPage nodeIds: ${available}` : ""}`,
      });
    }

    const prevSections = readPlainObjectArray(page.data?.sections);
    const pageLabel = String(page.data?.label || page.data?.route || page.id);
    if (prevSections.length === 0) {
      return JSON.stringify({
        ok: false,
        error: "action_not_found",
        webPageNodeId: page.id,
        message: `WebPage "${pageLabel}" (${page.id}) has no sections or actions.`,
      });
    }

    const found = findSectionAndActionInPage({
      sections: prevSections,
      sectionId: input.sectionId,
      sectionName: input.sectionName,
      actionId: input.actionId,
      actionName: input.actionName,
    });

    if (!found) {
      const availableActions = prevSections.flatMap((s) =>
        readPlainObjectArray(s.actions).map(
          (a) => `${String(s.name || s.id)} > ${String(a.name || a.id)} (id="${String(a.id || "")}")`,
        ),
      );
      return JSON.stringify({
        ok: false,
        error: "action_not_found",
        webPageNodeId: page.id,
        message: `Action "${input.actionName || input.actionId}" was not found on WebPage "${pageLabel}" (${page.id}).${availableActions.length > 0 ? ` Available actions: ${availableActions.join(", ")}` : ""}`,
      });
    }

    const targetSectionIdx = found.sectionIndex;
    const targetAction = found.action;
    const targetSection = prevSections[targetSectionIdx]!;
    const sectionId = String(targetSection.id || "");
    const sectionName = String(targetSection.name || sectionId || "Main Content");
    const removedActionId =
      typeof targetAction.id === "string" ? targetAction.id : "";
    const removedActionName =
      typeof targetAction.name === "string"
        ? targetAction.name
        : input.actionName || removedActionId;

    const prevActions = readPlainObjectArray(targetSection.actions);
    const nextActions = prevActions.filter((a) => a !== targetAction && (removedActionId ? a.id !== removedActionId : true));

    const prevComponents = readPlainObjectArray(targetSection.componentBindings);
    const removeBound = input.removeBoundComponents !== false;
    const nextComponents = removeBound
      ? prevComponents.filter((c) => {
          if (removedActionId && c.actionId === removedActionId) return false;
          if (
            !c.actionId &&
            typeof c.actionName === "string" &&
            c.actionName.trim().toLowerCase() === removedActionName.trim().toLowerCase()
          ) {
            return false;
          }
          return true;
        })
      : prevComponents;
    const removedComponentCount = prevComponents.length - nextComponents.length;

    // Clean up incident edges and orphaned page_ref nodes mirroring UI handleDeleteAction
    const matchingEdges = removedActionId
      ? edges.filter(
          (e) =>
            (e.source === page.id && matchesActionHandle(e.sourceHandle, removedActionId)) ||
            (e.target === page.id && matchesActionHandle(e.targetHandle, removedActionId)),
        )
      : [];

    const deletedEdgeIds = new Set<string>();
    for (const edge of matchingEdges) {
      await convexRemoveEdge(convex, projectId, edge.id);
      deletedEdgeIds.add(edge.id);
      const otherNodeId = edge.source === page.id ? edge.target : edge.source;
      const otherNode = nodes.find((n) => n.id === otherNodeId);
      if (otherNode && otherNode.type === "page_ref") {
        const remaining = edges.filter(
          (e) => e.target === otherNode.id && !deletedEdgeIds.has(e.id),
        );
        if (remaining.length === 0) {
          await convexRemoveNode(convex, projectId, otherNode.id);
        }
      }
    }

    const updatedSection = {
      ...targetSection,
      actions: nextActions,
      componentBindings: nextComponents,
    };
    const nextSections = prevSections.map((s, idx) =>
      idx === targetSectionIdx ? updatedSection : s,
    );

    try {
      await patchWebPageSectionsWithStudioSync({
        convex,
        projectId,
        page,
        nextSections,
      });
    } catch (err) {
      logger.error(
        `[remove_web_page_action] convexPatchNodeData failed on page=${page.id} section=${sectionId} action=${removedActionId}:`,
        err,
      );
      throw err;
    }

    logger.info(
      `[remove_web_page_action] page=${page.id} (${pageLabel}) section=${sectionId} ("${sectionName}") removedAction="${removedActionName}" (${removedActionId}) removedComponents=${removedComponentCount} removedEdges=${deletedEdgeIds.size}`,
    );

    return JSON.stringify({
      ok: true,
      webPageNodeId: page.id,
      webPageLabel: pageLabel,
      sectionId,
      sectionName,
      removedAction: {
        id: removedActionId,
        name: removedActionName,
      },
      removedComponentCount,
      removedEdgeCount: deletedEdgeIds.size,
      message: `Removed action "${removedActionName}"${removedComponentCount > 0 ? ` and ${removedComponentCount} bound UI component(s)` : ""} from section "${sectionName}" on WebPage "${pageLabel}" (${page.id}); removed ${deletedEdgeIds.size} connected edge(s).`,
    });
  },
  {
    name: "remove_web_page_action",
    description:
      "Delete a single action (and its bound UI button/component and connected action edges) from an existing WebPage section WITHOUT deleting the WebPage node or section. Always use this instead of `remove_graph_element` when removing a WebPage action. NEVER use this when renaming an action (use `rename_web_page_action` instead).",
    verboseParsingErrors: true,
    schema: z.preprocess(normalizeRemoveWebPageActionInput, removeWebPageActionSchema),
  },
);
