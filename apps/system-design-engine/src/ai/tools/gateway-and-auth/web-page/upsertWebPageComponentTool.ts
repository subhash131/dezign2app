import { tool } from "@langchain/core/tools";
import { generateCanvasId, hookItemSchema, type HookItem } from "@workspace/canvas";
import { z } from "zod";
import { fetchCanvasElements } from "../../../utils";
import { extractHumanConversationText } from "../../routeNaming";
import { resolveToolContext, snapshotToCanvasRecords } from "../../shared";
import { isPlainObject, readPlainObjectArray } from "../helpers";
import { detectAuthPageDomainPollution } from "./authPageGuard";
import { hydrateTargetWebPageNode, resolveTargetWebPage } from "./sectionHelpers";
import {
  COMPONENT_TYPE_ALIASES,
  pickNonEmptyString,
  stripNullishFields,
  webPageComponentBindingInputSchema,
} from "./sectionInputNormalization";
import { patchWebPageSectionsWithStudioSync } from "./studioHelpers";
import { buildSectionComponents } from "./upsertWebPageSectionTool";
import { normalizeWebPageActionTriggerEvent } from "./webPageActionConvention";

export const upsertWebPageComponentBaseSchema = webPageComponentBindingInputSchema.extend({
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

function normalizeUpsertWebPageComponentInput(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next = stripNullishFields(raw);
  const pageRef = pickNonEmptyString(
    next.webPageNodeId,
    next.pageId,
    next.nodeId,
    next.webPageId,
  );
  if (pageRef) next.webPageNodeId = pageRef;
  const rawComp = pickNonEmptyString(next.component, next.componentType, next.type);
  if (rawComp) {
    const lower = rawComp.toLowerCase();
    next.component = COMPONENT_TYPE_ALIASES[lower] ?? lower;
  }
  return next;
}

/**
 * Single component-binding upsert mirroring `WebPageComponentConfig.tsx`:
 * supports multi-element `elements[]`, `visibilityRule`, `propMappings`, state/localHook
 * bindings, `valueSourceType`/`valueStoreName`, and action bindings without overwriting
 * sibling section items.
 */
export const upsertWebPageComponentTool = tool(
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
      componentTypes: [input.component],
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

    const prevComponents =
      existingIdx >= 0 ? readPlainObjectArray(prevSection?.componentBindings) : [];
    const prevStates = existingIdx >= 0 ? readPlainObjectArray(prevSection?.stateObjects) : [];
    const prevActions = existingIdx >= 0 ? readPlainObjectArray(prevSection?.actions) : [];
    const parsedSectionHooks = z.array(hookItemSchema).safeParse(prevSection?.localHooks);
    const sectionLocalHooks: HookItem[] = parsedSectionHooks.success
      ? parsedSectionHooks.data
      : [];
    const parsedPageHooks = z.array(hookItemSchema).safeParse(page.data?.localHooks);
    const pageLocalHooks: HookItem[] = parsedPageHooks.success ? parsedPageHooks.data : [];

    const {
      webPageNodeId: _wp,
      sectionId: _sid,
      sectionName: _sname,
      ...compInput
    } = input;

    const existingCompMatch = prevComponents.find(
      (pc) =>
        (compInput.id && pc.id === compInput.id) ||
        (compInput.name &&
          typeof pc.name === "string" &&
          pc.name.trim().toLowerCase() === compInput.name.trim().toLowerCase()),
    );
    const mergedCompInput = {
      ...compInput,
      ...(existingCompMatch && !compInput.id && typeof existingCompMatch.id === "string"
        ? { id: existingCompMatch.id }
        : {}),
    };

    const builtComponents = buildSectionComponents(
      [mergedCompInput],
      prevStates.map((st) => ({
        id: String(st.id || ""),
        name: String(st.name || ""),
        type: String(st.type || "string"),
        isArray: Boolean(st.isArray),
        ...(typeof st.storeName === "string" ? { storeName: st.storeName } : {}),
      })),
      prevActions.map((act) => ({
        id: String(act.id || ""),
        name: String(act.name || ""),
        event:
          normalizeWebPageActionTriggerEvent(
            typeof act.event === "string" ? act.event : undefined,
          ) ?? "click",
        actionSteps: [],
      })),
      [...sectionLocalHooks, ...pageLocalHooks],
      {
        sectionId,
        sectionName,
        pageId: page.id,
        pageLabel: String(page.data?.route || page.data?.label || page.id),
        sectionLocalHookIds: new Set(sectionLocalHooks.map((h) => h.id)),
        prevComponents,
      },
    );
    const builtComponent = builtComponents[0]!;
    const mergedComponents = [
      ...prevComponents.filter((pc) => pc.id !== builtComponent.id),
      builtComponent,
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
      actions: prevActions,
      stateObjects: prevStates,
      componentBindings: mergedComponents,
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

    return JSON.stringify({
      ok: true,
      webPageNodeId: page.id,
      sectionId,
      sectionName,
      componentBinding: builtComponent,
      message: `Upserted ${builtComponent.componentType} component "${builtComponent.name}" in section "${sectionName}" on WebPage "${String(page.data?.label || page.id)}".`,
    });
  },
  {
    name: "upsert_web_page_component",
    description:
      "Upsert a single UI component binding inside a WebPage section (mirroring WebPageComponentConfig.tsx): multi-element elements[], visibilityRule, propMappings (labelBinding, valueBinding, onChangeActionId, extraProps, sidebar/topbar/chat props), state/localHook bindings, disabled/loading guards, and action bindings.",
    schema: z.preprocess(
      normalizeUpsertWebPageComponentInput,
      upsertWebPageComponentBaseSchema,
    ),
  },
);
