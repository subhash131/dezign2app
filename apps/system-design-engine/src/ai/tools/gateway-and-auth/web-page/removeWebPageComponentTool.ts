import { tool } from "@langchain/core/tools";
import { logger } from "@workspace/logger";
import { z } from "zod";
import { fetchCanvasElements } from "../../../utils";
import { patchWebPageSectionsWithStudioSync } from "./studioHelpers";
import { resolveToolContext, snapshotToCanvasRecords } from "../../shared";
import { isPlainObject, readPlainObjectArray } from "../helpers";
import {
  hydrateTargetWebPageNode,
  normalizePageLookupKey,
  resolveTargetWebPage,
} from "./sectionHelpers";
import { pickNonEmptyString, stripNullishFields } from "./sectionInputNormalization";

function normalizeRemoveWebPageComponentInput(raw: unknown): unknown {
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

  const sectionName = pickNonEmptyString(next.sectionName, next.section);
  if (sectionName) next.sectionName = sectionName;

  const componentId = pickNonEmptyString(
    next.componentId,
    next.compId,
    next.bindingId,
    next.id,
  );
  if (componentId) next.componentId = componentId;

  const componentName = pickNonEmptyString(
    next.componentName,
    next.name,
    next.label,
    next.title,
  );
  if (componentName) next.componentName = componentName;

  const componentType = pickNonEmptyString(next.componentType, next.component);
  if (componentType) next.componentType = componentType;

  return next;
}

const removeWebPageComponentSchema = z.object({
  webPageNodeId: z
    .string()
    .describe("Existing WebPage or layout node ID, label, or route (e.g. 'layout' or 'page-...')"),
  sectionId: z
    .string()
    .optional()
    .describe("Optional sectionId; omit to search all sections on the WebPage"),
  sectionName: z
    .string()
    .optional()
    .describe("Optional section name (e.g. 'Header Navigation')"),
  componentId: z
    .string()
    .optional()
    .describe("Exact componentBinding ID to delete (e.g. 'comp-...')"),
  componentName: z
    .string()
    .optional()
    .describe("Component name or label to delete (e.g. 'AppTopbar')"),
  componentType: z
    .string()
    .optional()
    .describe("Optional componentType fallback (e.g. 'topbar', 'sidebar', 'button')"),
});

function findMatchingComponentInSection(
  components: readonly Record<string, unknown>[],
  params: {
    componentId?: string;
    componentName?: string;
    componentType?: string;
  },
): { match?: Record<string, unknown>; ambiguous?: Record<string, unknown>[] } {
  const { componentId, componentName, componentType } = params;

  if (componentId) {
    const byId = components.find(
      (c) => typeof c.id === "string" && c.id.trim() === componentId.trim(),
    );
    if (byId) return { match: byId };
  }

  if (componentName) {
    const lower = componentName.trim().toLowerCase();
    const byExactNameOrLabel = components.filter(
      (c) =>
        (typeof c.name === "string" && c.name.trim().toLowerCase() === lower) ||
        (typeof c.label === "string" && c.label.trim().toLowerCase() === lower),
    );
    if (byExactNameOrLabel.length === 1) return { match: byExactNameOrLabel[0] };
    if (byExactNameOrLabel.length > 1) return { ambiguous: byExactNameOrLabel };

    const slug = normalizePageLookupKey(componentName);
    if (slug) {
      const bySlug = components.filter(
        (c) =>
          (typeof c.name === "string" && normalizePageLookupKey(c.name) === slug) ||
          (typeof c.label === "string" && normalizePageLookupKey(c.label) === slug),
      );
      if (bySlug.length === 1) return { match: bySlug[0] };
      if (bySlug.length > 1) return { ambiguous: bySlug };
    }

    const byTypeFromName = components.filter(
      (c) =>
        typeof c.componentType === "string" &&
        c.componentType.trim().toLowerCase() === lower,
    );
    if (byTypeFromName.length === 1) return { match: byTypeFromName[0] };
    if (byTypeFromName.length > 1) return { ambiguous: byTypeFromName };
  }

  if (componentType) {
    const typeLower = componentType.trim().toLowerCase();
    const byType = components.filter(
      (c) =>
        typeof c.componentType === "string" &&
        c.componentType.trim().toLowerCase() === typeLower,
    );
    if (byType.length === 1) return { match: byType[0] };
    if (byType.length > 1) return { ambiguous: byType };
  }

  return {};
}

function orderSectionsForSearch(
  sections: readonly Record<string, unknown>[],
  sectionId?: string,
  sectionName?: string,
): readonly Record<string, unknown>[] {
  if (!sectionId && !sectionName) return sections;
  const sectionNameLower = sectionName?.trim().toLowerCase();
  const sectionNameSlug = sectionName ? normalizePageLookupKey(sectionName) : "";

  const preferred = sections.filter((s) => {
    if (sectionId && typeof s.id === "string" && s.id === sectionId) {
      return true;
    }
    if (sectionName && typeof s.name === "string") {
      if (s.name.trim().toLowerCase() === sectionNameLower) return true;
      if (sectionNameSlug && normalizePageLookupKey(s.name) === sectionNameSlug) {
        return true;
      }
    }
    return false;
  });

  return preferred.length > 0
    ? [...preferred, ...sections.filter((s) => !preferred.includes(s))]
    : sections;
}

/**
 * Safely deletes a single UI component (`componentBindings` entry) from a WebPage or
 * layout section WITHOUT deleting the WebPage node, section, or unrelated fields.
 */
export const removeWebPageComponentTool = tool(
  async (input, config) => {
    if (!input.componentId && !input.componentName && !input.componentType) {
      return JSON.stringify({
        ok: false,
        error: "missing_component_target",
        message:
          "Provide `componentId`, `componentName`, or `componentType` to specify which UI component to remove.",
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
        error: "component_not_found",
        webPageNodeId: page.id,
        message: `WebPage "${pageLabel}" (${page.id}) has no sections or UI components.`,
      });
    }

    const searchOrder = orderSectionsForSearch(
      prevSections,
      input.sectionId,
      input.sectionName,
    );

    let targetSectionIdx = -1;
    let targetComponent: Record<string, unknown> | undefined;
    let ambiguousMatches: Record<string, unknown>[] | undefined;

    for (const sec of searchOrder) {
      const secComponents = readPlainObjectArray(sec.componentBindings);
      const res = findMatchingComponentInSection(secComponents, {
        componentId: input.componentId,
        componentName: input.componentName,
        componentType: input.componentType,
      });
      if (res.match) {
        targetSectionIdx = prevSections.indexOf(sec);
        targetComponent = res.match;
        break;
      }
      if (res.ambiguous && !ambiguousMatches) {
        ambiguousMatches = res.ambiguous;
      }
    }

    if (!targetComponent && ambiguousMatches && ambiguousMatches.length > 0) {
      const choices = ambiguousMatches
        .map(
          (c) =>
            `${String(c.name || c.componentType || "component")} (id="${String(c.id || "")}", type="${String(c.componentType || "")}")`,
        )
        .join(", ");
      return JSON.stringify({
        ok: false,
        error: "ambiguous_component_target",
        webPageNodeId: page.id,
        message: `Multiple UI components matched on WebPage "${pageLabel}" (${page.id}). Specify \`componentId\` or \`componentName\`: ${choices}`,
      });
    }

    if (!targetComponent || targetSectionIdx < 0) {
      const availableComponents = prevSections.flatMap((s) =>
        readPlainObjectArray(s.componentBindings).map(
          (c) =>
            `${String(s.name || s.id)} > ${String(c.name || c.componentType || c.id)} (id="${String(c.id || "")}", type="${String(c.componentType || "")}")`,
        ),
      );
      return JSON.stringify({
        ok: false,
        error: "component_not_found",
        webPageNodeId: page.id,
        message: `UI component "${input.componentName || input.componentId || input.componentType}" was not found on WebPage "${pageLabel}" (${page.id}).${availableComponents.length > 0 ? ` Available components: ${availableComponents.join(", ")}` : ""}`,
      });
    }

    const targetSection = prevSections[targetSectionIdx]!;
    const sectionId = String(targetSection.id || "");
    const sectionName = String(targetSection.name || sectionId || "Main Content");
    const removedCompId =
      typeof targetComponent.id === "string" ? targetComponent.id : "";
    const removedCompName =
      typeof targetComponent.name === "string" && targetComponent.name
        ? targetComponent.name
        : typeof targetComponent.label === "string" && targetComponent.label
          ? targetComponent.label
          : input.componentName || removedCompId;
    const removedCompType =
      typeof targetComponent.componentType === "string"
        ? targetComponent.componentType
        : "";

    const prevComponents = readPlainObjectArray(targetSection.componentBindings);
    const nextComponents = prevComponents.filter(
      (c) =>
        c !== targetComponent &&
        (removedCompId ? c.id !== removedCompId : true),
    );

    const updatedSection = {
      ...targetSection,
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
        `[remove_web_page_component] convexPatchNodeData failed on page=${page.id} section=${sectionId} component=${removedCompId}:`,
        err,
      );
      throw err;
    }

    logger.info(
      `[remove_web_page_component] page=${page.id} (${pageLabel}) section=${sectionId} ("${sectionName}") removedComponent="${removedCompName}" (${removedCompId}, type=${removedCompType}) remaining=${nextComponents.length}`,
    );

    return JSON.stringify({
      ok: true,
      webPageNodeId: page.id,
      webPageLabel: pageLabel,
      sectionId,
      sectionName,
      removedComponent: {
        id: removedCompId,
        name: removedCompName,
        ...(removedCompType ? { componentType: removedCompType } : {}),
      },
      remainingComponentCount: nextComponents.length,
      message: `Removed UI component "${removedCompName}" from section "${sectionName}" on WebPage "${pageLabel}" (${page.id}); ${nextComponents.length} component(s) remain in this section.`,
    });
  },
  {
    name: "remove_web_page_component",
    description:
      "Delete a single UI component (`componentBindings` item, e.g. `AppTopbar`, `topbar`, `sidebar`, `card`, `button`) from an existing WebPage or zone layout section WITHOUT deleting the WebPage node, section, or changing `renderMode`. Always use this instead of `upsert_web_page_section` or `remove_graph_element` when removing a UI component from a section.",
    verboseParsingErrors: true,
    schema: z.preprocess(
      normalizeRemoveWebPageComponentInput,
      removeWebPageComponentSchema,
    ),
  },
);
