import { tool } from "@langchain/core/tools";
import { logger } from "@workspace/logger";
import { z } from "zod";
import { fetchCanvasElements } from "../../../utils";
import { patchWebPageSectionsWithStudioSync } from "./studioHelpers";
import { resolveToolContext, snapshotToCanvasRecords } from "../../shared";
import { isPlainObject, readPlainObjectArray } from "../helpers";
import {
  findSectionAndActionInPage,
  hydrateTargetWebPageNode,
  resolveTargetWebPage,
} from "./sectionHelpers";
import { pickNonEmptyString, stripNullishFields } from "./sectionInputNormalization";

function normalizeRenameWebPageActionInput(raw: unknown): unknown {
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

  const actionName = pickNonEmptyString(
    next.actionName,
    next.oldActionName,
    next.oldName,
    next.fromName,
    next.currentName,
  );
  if (actionName) next.actionName = actionName;

  const newActionName = pickNonEmptyString(
    next.newActionName,
    next.newName,
    next.toName,
    next.targetName,
    next.renameTo,
    actionId || actionName ? next.name : undefined,
    actionId || actionName ? next.title : undefined,
  );
  if (newActionName) next.newActionName = newActionName;

  return next;
}

const renameWebPageActionSchema = z.object({
  webPageNodeId: z
    .string()
    .describe("Existing WebPage node ID, label, or route (e.g. 'ai-conversation-interface' or 'page-...')"),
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
    .describe("Existing action ID to rename (e.g. 'act_...')"),
  actionName: z
    .string()
    .optional()
    .describe("Current action name to rename (e.g. 'invokeConversationApi')"),
  newActionName: z
    .string()
    .describe("New name for the existing action (e.g. 'send message')"),
  updateBoundComponentLabels: z
    .boolean()
    .default(false)
    .describe("Optionally update bound component labels/names if they matched the old action name (default false)"),
});

function matchesActionReference(
  candidate: Record<string, unknown>,
  targetActionId: string,
  prevNameLower: string,
): boolean {
  if (targetActionId && candidate.actionId === targetActionId) return true;
  if (
    !candidate.actionId &&
    typeof candidate.actionName === "string" &&
    candidate.actionName.trim().toLowerCase() === prevNameLower
  ) {
    return true;
  }
  return false;
}

function updateStaticNavItemsActionName(
  items: unknown,
  targetActionId: string,
  prevNameLower: string,
  nextName: string,
): { nextItems: unknown; updatedCount: number } {
  if (!Array.isArray(items)) return { nextItems: items, updatedCount: 0 };
  let updatedCount = 0;
  const nextItems = items.map((item) => {
    if (!isPlainObject(item)) return item;
    const matchesById = Boolean(targetActionId && item.actionId === targetActionId);
    const matchesByName =
      typeof item.actionName === "string" &&
      item.actionName.trim().toLowerCase() === prevNameLower;
    if (!matchesById && !matchesByName) return item;
    updatedCount += 1;
    return { ...item, actionName: nextName };
  });
  return { nextItems, updatedCount };
}

/**
 * Renames a single action in-place inside a WebPage section while preserving its
 * `actionId`, `event`, `scope`, `actionSteps`, `storeActionBinding(s)`, connected
 * canvas edges, and updating bound `componentBindings` references.
 */
export const renameWebPageActionTool = tool(
  async (input, config) => {
    const trimmedNewName = input.newActionName.trim();
    if (!trimmedNewName) {
      return JSON.stringify({
        ok: false,
        error: "missing_new_action_name",
        message: "Provide a non-empty `newActionName` to rename the action.",
      });
    }
    if (!input.actionId && !input.actionName) {
      return JSON.stringify({
        ok: false,
        error: "missing_action_target",
        message: "Provide `actionId` or `actionName` to specify which action to rename.",
      });
    }

    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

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

    const targetSection = prevSections[found.sectionIndex]!;
    const targetAction = found.action;
    const sectionId = String(targetSection.id || "");
    const sectionName = String(targetSection.name || sectionId || "Main Content");
    const targetActionId = typeof targetAction.id === "string" ? targetAction.id : "";
    const previousActionName =
      typeof targetAction.name === "string"
        ? targetAction.name
        : input.actionName || targetActionId;
    const prevNameLower = previousActionName.trim().toLowerCase();
    const nextNameLower = trimmedNewName.toLowerCase();

    const prevActions = readPlainObjectArray(targetSection.actions);
    const duplicateAction = prevActions.find(
      (a) =>
        a !== targetAction &&
        (!targetActionId || a.id !== targetActionId) &&
        typeof a.name === "string" &&
        a.name.trim().toLowerCase() === nextNameLower,
    );
    if (duplicateAction) {
      return JSON.stringify({
        ok: false,
        error: "duplicate_action_name",
        webPageNodeId: page.id,
        sectionId,
        message: `Section "${sectionName}" on WebPage "${pageLabel}" already has another action named "${String(duplicateAction.name)}" (id="${String(duplicateAction.id || "")}"). Choose a distinct \`newActionName\`.`,
      });
    }

    const nextActions = prevActions.map((a) =>
      a === targetAction || (targetActionId && a.id === targetActionId)
        ? { ...a, name: trimmedNewName }
        : a,
    );

    const prevComponents = readPlainObjectArray(targetSection.componentBindings);
    let updatedBindingsCount = 0;
    const nextComponents = prevComponents.map((comp) => {
      let nextComp: Record<string, unknown> = comp;
      let changed = false;

      if (matchesActionReference(comp, targetActionId, prevNameLower)) {
        updatedBindingsCount += 1;
        changed = true;
        nextComp = {
          ...nextComp,
          actionName: trimmedNewName,
        };
        if (input.updateBoundComponentLabels) {
          if (
            typeof comp.label === "string" &&
            comp.label.trim().toLowerCase() === prevNameLower
          ) {
            nextComp.label = trimmedNewName;
          }
          if (
            typeof comp.name === "string" &&
            comp.name.trim().toLowerCase() === prevNameLower
          ) {
            nextComp.name = trimmedNewName;
          }
        }
      }

      if (isPlainObject(comp.propMappings)) {
        const nextProps: Record<string, unknown> = { ...comp.propMappings };
        let propsChanged = false;

        const staticRes = updateStaticNavItemsActionName(
          nextProps.sidebarStaticItems,
          targetActionId,
          prevNameLower,
          trimmedNewName,
        );
        if (staticRes.updatedCount > 0) {
          nextProps.sidebarStaticItems = staticRes.nextItems;
          updatedBindingsCount += staticRes.updatedCount;
          propsChanged = true;
        }

        const topbarRes = updateStaticNavItemsActionName(
          nextProps.topbarStaticItems,
          targetActionId,
          prevNameLower,
          trimmedNewName,
        );
        if (topbarRes.updatedCount > 0) {
          nextProps.topbarStaticItems = topbarRes.nextItems;
          updatedBindingsCount += topbarRes.updatedCount;
          propsChanged = true;
        }

        if (Array.isArray(nextProps.sidebarGroups)) {
          let groupsUpdated = 0;
          nextProps.sidebarGroups = nextProps.sidebarGroups.map((grp) => {
            if (!isPlainObject(grp)) return grp;
            const grpItems = updateStaticNavItemsActionName(
              grp.items,
              targetActionId,
              prevNameLower,
              trimmedNewName,
            );
            if (grpItems.updatedCount === 0) return grp;
            groupsUpdated += grpItems.updatedCount;
            return { ...grp, items: grpItems.nextItems };
          });
          if (groupsUpdated > 0) {
            updatedBindingsCount += groupsUpdated;
            propsChanged = true;
          }
        }

        for (const propKey of ["chatOnSendActionName", "chatOnFetchActionName"] as const) {
          const val = nextProps[propKey];
          if (typeof val === "string" && val.trim().toLowerCase() === prevNameLower) {
            nextProps[propKey] = trimmedNewName;
            updatedBindingsCount += 1;
            propsChanged = true;
          }
        }

        if (propsChanged) {
          changed = true;
          nextComp = { ...nextComp, propMappings: nextProps };
        }
      }

      return changed ? nextComp : comp;
    });

    const updatedSection = {
      ...targetSection,
      actions: nextActions,
      componentBindings: nextComponents,
    };
    const nextSections = prevSections.map((s, idx) =>
      idx === found.sectionIndex ? updatedSection : s,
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
        `[rename_web_page_action] convexPatchNodeData failed on page=${page.id} section=${sectionId} action=${targetActionId}:`,
        err,
      );
      throw err;
    }

    const preservedStepCount = Array.isArray(targetAction.actionSteps)
      ? targetAction.actionSteps.length
      : 0;

    logger.info(
      `[rename_web_page_action] page=${page.id} (${pageLabel}) section=${sectionId} ("${sectionName}") action=${targetActionId} "${previousActionName}" -> "${trimmedNewName}" updatedBindings=${updatedBindingsCount} preservedSteps=${preservedStepCount}`,
    );

    return JSON.stringify({
      ok: true,
      webPageNodeId: page.id,
      webPageLabel: pageLabel,
      sectionId,
      sectionName,
      actionId: targetActionId,
      previousActionName,
      newActionName: trimmedNewName,
      updatedBindingsCount,
      preservedStepCount,
      message: `Renamed action "${previousActionName}" to "${trimmedNewName}" (${targetActionId}) in section "${sectionName}" on WebPage "${pageLabel}" (${page.id}), preserving ${preservedStepCount} action step(s) and all connected edges${updatedBindingsCount > 0 ? ` and updating ${updatedBindingsCount} binding reference(s)` : ""}.`,
    });
  },
  {
    name: "rename_web_page_action",
    description:
      "Rename an existing action in-place inside a WebPage section WITHOUT removing or recreating it. Preserves its `actionId`, `event`, `actionSteps`, `storeActionBinding(s)`, and all connected edges (`events-<actionId>`), while updating bound `componentBindings[].actionName` references.",
    verboseParsingErrors: true,
    schema: z.preprocess(normalizeRenameWebPageActionInput, renameWebPageActionSchema),
  },
);
