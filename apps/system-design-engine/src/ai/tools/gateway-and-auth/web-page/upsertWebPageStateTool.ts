import { tool } from "@langchain/core/tools";
import { generateCanvasId } from "@workspace/canvas";
import { z } from "zod";
import { fetchCanvasElements } from "../../../utils";
import { extractHumanConversationText } from "../../routeNaming";
import { resolveToolContext, snapshotToCanvasRecords, UNTYPED_GENERIC_STATE_TYPES } from "../../shared";
import { isPlainObject, readPlainObjectArray } from "../helpers";
import { detectAuthPageDomainPollution } from "./authPageGuard";
import { hydrateTargetWebPageNode, resolveTargetWebPage } from "./sectionHelpers";
import {
  pickNonEmptyString,
  stripNullishFields,
  webPageStateObjectInputSchema,
} from "./sectionInputNormalization";
import { patchWebPageSectionsWithStudioSync } from "./studioHelpers";
import {
  buildSectionStates,
  ensureStateStoresForSectionStates,
  wireSectionEdges,
} from "./upsertWebPageSectionTool";

export const upsertWebPageStateBaseSchema = webPageStateObjectInputSchema.extend({
  webPageNodeId: z
    .string()
    .describe("Target WebPage node ID, label, or route"),
  sectionId: z
    .string()
    .optional()
    .describe("Existing sectionId to target (defaults to first section)"),
  sectionName: z
    .string()
    .optional()
    .describe("Section title when matching by name or creating a new section"),
});

function normalizeUpsertWebPageStateInput(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next = stripNullishFields(raw);
  const pageRef = pickNonEmptyString(
    next.webPageNodeId,
    next.pageId,
    next.nodeId,
    next.webPageId,
  );
  if (pageRef) next.webPageNodeId = pageRef;
  const name = pickNonEmptyString(next.name, next.stateName, next.variableName);
  if (name) next.name = name;
  return next;
}

/**
 * Single state-slice upsert mirroring `WebPageStateConfig.tsx` without modifying
 * sibling actions, hooks, or components.
 */
export const upsertWebPageStateTool = tool(
  async (input, config) => {
    const { state, projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges, endpoints } = snapshotToCanvasRecords(snapshot);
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
      stateNames: [input.name],
      userText,
    });
    if (!authGuard.ok) {
      return JSON.stringify({
        ok: false,
        error: authGuard.error,
        message: authGuard.message,
      });
    }

    const prevSections = readPlainObjectArray(page.data?.sections);
    const matchedSection =
      (input.sectionId ? prevSections.find((s) => s.id === input.sectionId) : undefined) ??
      (input.sectionName
        ? prevSections.find(
            (s) =>
              typeof s.name === "string" &&
              s.name.trim().toLowerCase() === input.sectionName!.trim().toLowerCase(),
          )
        : undefined) ??
      prevSections[0];

    const sectionId =
      input.sectionId ||
      (typeof matchedSection?.id === "string" ? matchedSection.id : undefined) ||
      generateCanvasId("sec");
    const existingIdx = prevSections.findIndex((s) => s.id === sectionId);
    const prevSection = existingIdx >= 0 ? prevSections[existingIdx] : undefined;
    const sectionName =
      (typeof prevSection?.name === "string" && prevSection.name) ||
      input.sectionName ||
      "Main Content";

    const prevStates = existingIdx >= 0 ? readPlainObjectArray(prevSection?.stateObjects) : [];
    const {
      webPageNodeId: _wp,
      sectionId: _sid,
      sectionName: _sname,
      ...stateInput
    } = input;

    const existingStateMatch = prevStates.find(
      (ps) =>
        (stateInput.id && ps.id === stateInput.id) ||
        (typeof ps.name === "string" &&
          ps.name.trim().toLowerCase() === stateInput.name.trim().toLowerCase()),
    );
    const mergedInputState = {
      ...stateInput,
      ...(existingStateMatch && !stateInput.id && typeof existingStateMatch.id === "string"
        ? { id: existingStateMatch.id }
        : {}),
    };

    const stateStores = nodes.filter((n) => n.type === "state_store");
    const provisionedStores = await ensureStateStoresForSectionStates({
      convex,
      projectId,
      page,
      inputStates: [mergedInputState],
      nodes,
      stateStores,
    });
    const builtStates = buildSectionStates([mergedInputState], nodes, stateStores);
    const builtState = builtStates[0]!;
    const mergedStates = [
      ...prevStates.filter(
        (ps) =>
          ps.id !== builtState.id &&
          String(ps.name || "").trim().toLowerCase() !== builtState.name.trim().toLowerCase(),
      ),
      builtState,
    ];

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
      stateObjects: mergedStates,
      componentBindings:
        existingIdx >= 0 ? readPlainObjectArray(prevSection?.componentBindings) : [],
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
    });

    const { wiredStoreBindings } = await wireSectionEdges({
      convex,
      projectId,
      pageId: page.id,
      sectionId,
      nodes,
      edges,
      endpoints,
      builtStates: [builtState],
      builtActions: [],
      hookRefs: [],
      removedHookRefs: [],
    });

    const untypedWarning = UNTYPED_GENERIC_STATE_TYPES.has(
      String(builtState.type || "").trim().toLowerCase(),
    )
      ? [
          `Section state "${builtState.name}" uses untyped "${builtState.type}". Select an existing TypesNode / DB entity type (customTypeId: "type-entity-<id>") or create a concrete interface via upsert_types_node.`,
        ]
      : [];

    return JSON.stringify({
      ok: true,
      webPageNodeId: page.id,
      sectionId,
      sectionName,
      stateObject: builtState,
      provisionedStores,
      wiredStoreBindings,
      ...(untypedWarning.length > 0 ? { warnings: untypedWarning } : {}),
      message: `Upserted state "${builtState.name}" (${builtState.type}) in section "${sectionName}" on WebPage "${String(page.data?.label || page.id)}".`,
    });
  },
  {
    name: "upsert_web_page_state",
    description:
      "Upsert a single rendered state slice inside a WebPage section (mirroring WebPageStateConfig.tsx): type, isArray, defaultValue, description, Zustand storeId/storeName/fieldId link, customTypeId, and renderConfig. Do NOT use for single-page form inputs (use section localHooks[] instead).",
    schema: z.preprocess(normalizeUpsertWebPageStateInput, upsertWebPageStateBaseSchema),
  },
);
