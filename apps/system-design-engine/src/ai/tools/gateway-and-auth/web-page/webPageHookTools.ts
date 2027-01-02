import { tool } from "@langchain/core/tools";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import { toConvexHookItem } from "@workspace/backend/canvas/webPageSyncPayload";
import {
  generateCanvasId,
  hookItemSchema,
  hookReducerActionSchema,
  reactHookTypeSchema,
  type HookItem,
} from "@workspace/canvas";
import { z } from "zod";
import { convexPatchNodeData, fetchCanvasElements } from "../../../utils";
import { buildNormalizedHookItem, type HookItemDraftInput } from "../../hookHelpers";
import { extractHumanConversationText } from "../../routeNaming";
import { resolveToolContext, snapshotToCanvasRecords } from "../../shared";
import { isPlainObject, readPlainObjectArray } from "../helpers";
import { detectAuthPageDomainPollution } from "./authPageGuard";
import { hydrateTargetWebPageNode, resolveTargetWebPage } from "./sectionHelpers";
import {
  pickNonEmptyString,
  stripNullishFields,
  webPageActionStepInputSchema,
} from "./sectionInputNormalization";
import { patchWebPageSectionsWithStudioSync } from "./studioHelpers";

export const upsertWebPageHookBaseSchema = z.object({
  webPageNodeId: z
    .string()
    .describe("Target WebPage node ID, label, or route (e.g. '/login' or 'page-...')"),
  scope: z
    .enum(["section", "page"])
    .optional()
    .describe("Hook scope: 'section' (default for form/UI hooks inside a section) or 'page'"),
  sectionId: z
    .string()
    .optional()
    .describe("Existing sectionId to target when scope='section' (defaults to first section)"),
  sectionName: z
    .string()
    .optional()
    .describe("Section title when matching by name or creating a new section (defaults to 'Main Content')"),
  id: z.string().optional().describe("Existing local hook ID to update in-place"),
  name: z
    .string()
    .describe("Clean variable or hook name (e.g. 'email', 'password', 'isLoading', 'filteredItems')"),
  hookType: reactHookTypeSchema
    .default("useState")
    .describe("Built-in React hook type: 'useState', 'useReducer', 'useRef', 'useMemo', 'useCallback', 'useEffect', 'useContext'"),
  description: z.string().optional(),
  valueType: z.string().optional().describe("TypeScript type, e.g. 'string', 'boolean', 'string[]'"),
  setterName: z.string().optional().describe("Setter name for useState, e.g. 'setEmail'"),
  initialValue: z.string().optional().describe("Initial value expression, e.g. '\"\"', 'false', '[]'"),
  deps: z.array(z.string()).optional(),
  effectTrigger: z.enum(["mount", "deps", "render"]).optional(),
  providerName: z.string().optional(),
  actions: z
    .array(hookReducerActionSchema.extend({ id: z.string().optional() }))
    .optional(),
  inputParams: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string(),
        type: z.string(),
        required: z.boolean().optional(),
        defaultValue: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
  returnSchema: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string(),
        type: z.string(),
        required: z.boolean().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
  logicMode: z.enum(["natural_language", "code", "steps"]).optional(),
  prompt: z.string().optional(),
  code: z.string().optional(),
  actionSteps: z.array(webPageActionStepInputSchema).optional(),
  hasCleanup: z.boolean().optional(),
  cleanupMode: z.enum(["natural_language", "code", "steps"]).optional(),
  cleanupPrompt: z.string().optional(),
  cleanupCode: z.string().optional(),
  cleanupSteps: z.array(webPageActionStepInputSchema).optional(),
});

function normalizeUpsertWebPageHookInput(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next = stripNullishFields(raw);
  const pageRef = pickNonEmptyString(
    next.webPageNodeId,
    next.pageId,
    next.nodeId,
    next.webPageId,
  );
  if (pageRef) next.webPageNodeId = pageRef;
  const name = pickNonEmptyString(
    next.name,
    next.hookName,
    next.varName,
    next.variableName,
  );
  if (name) next.name = name;
  const hookType = pickNonEmptyString(next.hookType, next.type);
  if (hookType) next.hookType = hookType;
  const setterName = pickNonEmptyString(next.setterName, next.setter);
  if (setterName) next.setterName = setterName;
  if (
    next.initialValue !== undefined &&
    typeof next.initialValue !== "string"
  ) {
    next.initialValue = JSON.stringify(next.initialValue);
  }
  return next;
}

/**
 * Dedicated single-hook upsert for WebPage `section.localHooks[]` and `page.localHooks[]`.
 * Leaves sibling `actions[]`, `stateObjects[]`, and `componentBindings[]` untouched.
 */
export const upsertWebPageHookTool = tool(
  async (input, config) => {
    const { state, projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);
    const userText = extractHumanConversationText(state);

    const webPages = nodes.filter((n) => n.type === "webPage");
    const page = await hydrateTargetWebPageNode({
      convex,
      projectId,
      nodes,
      page: resolveTargetWebPage(webPages, input.webPageNodeId),
    });
    if (!page) {
      return `Error: webPage "${input.webPageNodeId}" not found.`;
    }

    const authGuard = detectAuthPageDomainPollution({
      page,
      hookNames: [input.name],
      userText,
    });
    if (!authGuard.ok) {
      return JSON.stringify({
        ok: false,
        error: authGuard.error,
        message: authGuard.message,
      });
    }

    const {
      webPageNodeId: _wp,
      scope: inputScope,
      sectionId: inputSectionId,
      sectionName: inputSectionName,
      ...hookDraft
    } = input;

    const targetScope: "section" | "page" =
      inputScope === "page" ? "page" : "section";

    if (targetScope === "page") {
      const parsedPageHooks = z.array(hookItemSchema).safeParse(page.data?.localHooks);
      const prevPageHooks: HookItem[] = parsedPageHooks.success
        ? parsedPageHooks.data
        : [];
      const existingHook = prevPageHooks.find(
        (h) =>
          (hookDraft.id && h.id === hookDraft.id) ||
          h.name.trim().toLowerCase() === hookDraft.name.trim().toLowerCase(),
      );
      const built = buildNormalizedHookItem(
        hookDraft as HookItemDraftInput,
        "page",
        existingHook,
      );
      if (!built.ok) {
        return JSON.stringify({
          ok: false,
          error: "invalid_page_hook_scope",
          message: built.error,
        });
      }
      const nextPageHooks = existingHook
        ? prevPageHooks.map((h) => (h.id === existingHook.id ? built.hook : h))
        : [...prevPageHooks, built.hook];

      await convexPatchNodeData(convex, projectId, page.id, {
        localHooks: nextPageHooks,
      });
      await convex.mutation(api.canvas.upsertWebPageHook, {
        projectId: projectId as Id<"projects">,
        nodeId: page.id,
        hookId: built.hook.id,
        scope: "page",
        data: toConvexHookItem(built.hook),
      });

      return JSON.stringify({
        ok: true,
        webPageNodeId: page.id,
        scope: "page",
        hook: built.hook,
        message: `Upserted page-level ${built.hook.hookType} hook "${built.hook.name}" on WebPage "${String(page.data?.label || page.id)}".`,
      });
    }

    const prevSections = readPlainObjectArray(page.data?.sections);
    const matchedSection =
      (inputSectionId ? prevSections.find((s) => s.id === inputSectionId) : undefined) ??
      (inputSectionName
        ? prevSections.find(
            (s) =>
              typeof s.name === "string" &&
              s.name.trim().toLowerCase() === inputSectionName.trim().toLowerCase(),
          )
        : undefined) ??
      prevSections[0];

    const sectionId =
      inputSectionId ||
      (typeof matchedSection?.id === "string" ? matchedSection.id : undefined) ||
      generateCanvasId("sec");
    const existingIdx = prevSections.findIndex((s) => s.id === sectionId);
    const prevSection = existingIdx >= 0 ? prevSections[existingIdx] : undefined;
    const sectionName =
      (typeof prevSection?.name === "string" && prevSection.name) ||
      inputSectionName ||
      "Main Content";

    const parsedSecHooks = z
      .array(hookItemSchema)
      .safeParse(existingIdx >= 0 ? prevSection?.localHooks : undefined);
    const prevLocalHooks: HookItem[] = parsedSecHooks.success
      ? parsedSecHooks.data
      : [];
    const existingHook = prevLocalHooks.find(
      (h) =>
        (hookDraft.id && h.id === hookDraft.id) ||
        h.name.trim().toLowerCase() === hookDraft.name.trim().toLowerCase(),
    );

    const built = buildNormalizedHookItem(
      hookDraft as HookItemDraftInput,
      "section",
      existingHook,
    );
    if (!built.ok) {
      return JSON.stringify({
        ok: false,
        error: "invalid_section_hook_scope",
        message: built.error,
      });
    }

    const nextLocalHooks = existingHook
      ? prevLocalHooks.map((h) => (h.id === existingHook.id ? built.hook : h))
      : [...prevLocalHooks, built.hook];

    const updatedSection = {
      ...(prevSection || {}),
      id: sectionId,
      name: sectionName,
      renderMode:
        (typeof prevSection?.renderMode === "string" ? prevSection.renderMode : undefined) ||
        "client",
      loadStrategy:
        (typeof prevSection?.loadStrategy === "string" ? prevSection.loadStrategy : undefined) ||
        "eager",
      actions: existingIdx >= 0 ? readPlainObjectArray(prevSection?.actions) : [],
      stateObjects: existingIdx >= 0 ? readPlainObjectArray(prevSection?.stateObjects) : [],
      componentBindings:
        existingIdx >= 0 ? readPlainObjectArray(prevSection?.componentBindings) : [],
      localHooks: nextLocalHooks,
    };
    const nextSections =
      existingIdx >= 0
        ? prevSections.map((s, idx) => (idx === existingIdx ? updatedSection : s))
        : [...prevSections, updatedSection];

    await patchWebPageSectionsWithStudioSync({
      convex,
      projectId,
      page,
      nextSections,
      extraPatch: {
        renderMode: "client",
      },
    });

    return JSON.stringify({
      ok: true,
      webPageNodeId: page.id,
      scope: "section",
      sectionId,
      sectionName,
      hook: built.hook,
      message: `Upserted ${built.hook.hookType} hook "${built.hook.name}" in section "${sectionName}" on WebPage "${String(page.data?.label || page.id)}".`,
    });
  },
  {
    name: "upsert_web_page_hook",
    description:
      "Upsert a single React local hook (useState, useReducer, useRef, useMemo, useCallback, useEffect, useContext) inside a WebPage section or page without touching actions, stateObjects, or components.",
    schema: z.preprocess(normalizeUpsertWebPageHookInput, upsertWebPageHookBaseSchema),
  },
);

export const removeWebPageHookBaseSchema = z.object({
  webPageNodeId: z
    .string()
    .describe("Existing WebPage node ID, label, or route"),
  scope: z
    .enum(["section", "page"])
    .optional()
    .describe("Optional scope to search ('section' or 'page'); searches both if omitted"),
  sectionId: z.string().optional(),
  sectionName: z.string().optional(),
  hookId: z.string().optional().describe("Exact local hook ID to remove"),
  hookName: z.string().optional().describe("Local hook name to remove"),
});

function normalizeRemoveWebPageHookInput(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next = stripNullishFields(raw);
  const pageRef = pickNonEmptyString(
    next.webPageNodeId,
    next.pageId,
    next.nodeId,
    next.webPageId,
  );
  if (pageRef) next.webPageNodeId = pageRef;
  const hookId = pickNonEmptyString(next.hookId, next.id);
  if (hookId) next.hookId = hookId;
  const hookName = pickNonEmptyString(next.hookName, next.name);
  if (hookName) next.hookName = hookName;
  return next;
}

/**
 * Safely deletes a single local hook from a WebPage section or page-level `localHooks[]`.
 */
export const removeWebPageHookTool = tool(
  async (input, config) => {
    if (!input.hookId && !input.hookName) {
      return JSON.stringify({
        ok: false,
        error: "missing_hook_target",
        message: "Provide `hookId` or `hookName` to specify which local hook to remove.",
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
      return JSON.stringify({
        ok: false,
        error: "webpage_not_found",
        message: `WebPage "${input.webPageNodeId}" not found.`,
      });
    }

    const matchesTarget = (h: Record<string, unknown>) =>
      (input.hookId && h.id === input.hookId) ||
      (input.hookName &&
        typeof h.name === "string" &&
        h.name.trim().toLowerCase() === input.hookName.trim().toLowerCase());

    if (input.scope !== "section") {
      const pageHooks = readPlainObjectArray(page.data?.localHooks);
      const pageMatch = pageHooks.find(matchesTarget);
      if (pageMatch) {
        const nextPageHooks = pageHooks.filter((h) => h !== pageMatch);
        await convexPatchNodeData(convex, projectId, page.id, {
          localHooks: nextPageHooks,
        });
        if (typeof pageMatch.id === "string") {
          await convex.mutation(api.canvas.removeWebPageHook, {
            projectId: projectId as Id<"projects">,
            nodeId: page.id,
            hookId: pageMatch.id,
          });
        }
        return JSON.stringify({
          ok: true,
          webPageNodeId: page.id,
          scope: "page",
          removedHookId: pageMatch.id,
          removedHookName: pageMatch.name,
          message: `Removed page-level hook "${String(pageMatch.name || pageMatch.id)}" from WebPage "${String(page.data?.label || page.id)}".`,
        });
      }
    }

    if (input.scope !== "page") {
      const prevSections = readPlainObjectArray(page.data?.sections);
      for (let idx = 0; idx < prevSections.length; idx++) {
        const sec = prevSections[idx]!;
        if (input.sectionId && sec.id !== input.sectionId) continue;
        if (
          input.sectionName &&
          String(sec.name || "").trim().toLowerCase() !==
            input.sectionName.trim().toLowerCase()
        ) {
          continue;
        }
        const secHooks = readPlainObjectArray(sec.localHooks);
        const match = secHooks.find(matchesTarget);
        if (!match) continue;

        const nextSecHooks = secHooks.filter((h) => h !== match);
        const nextSections = prevSections.map((s, sIdx) =>
          sIdx === idx ? { ...s, localHooks: nextSecHooks } : s,
        );
        await patchWebPageSectionsWithStudioSync({
          convex,
          projectId,
          page,
          nextSections,
        });
        return JSON.stringify({
          ok: true,
          webPageNodeId: page.id,
          scope: "section",
          sectionId: sec.id,
          sectionName: sec.name,
          removedHookId: match.id,
          removedHookName: match.name,
          message: `Removed hook "${String(match.name || match.id)}" from section "${String(sec.name || sec.id)}" on WebPage "${String(page.data?.label || page.id)}".`,
        });
      }
    }

    return JSON.stringify({
      ok: false,
      error: "hook_not_found",
      webPageNodeId: page.id,
      message: `Local hook "${input.hookName || input.hookId}" was not found on WebPage "${String(page.data?.label || page.id)}".`,
    });
  },
  {
    name: "remove_web_page_hook",
    description:
      "Remove a single local hook from a WebPage section or page-level `localHooks[]` without affecting actions, stateObjects, or components.",
    schema: z.preprocess(normalizeRemoveWebPageHookInput, removeWebPageHookBaseSchema),
  },
);
