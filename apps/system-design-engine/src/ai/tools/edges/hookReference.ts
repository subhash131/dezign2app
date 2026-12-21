import {
  BACKEND_EDGE_CONNECTION,
  BACKEND_EDGE_HOOK_REFERENCE,
  BACKEND_EDGE_REFERENCE,
  getHookOutHandle,
  getSectionHookInHandle,
  parseHookHandleId,
  parseSectionHookInHandle,
  WEB_PAGE_IN_HANDLE,
  type HookItem,
} from "@workspace/canvas";
import { z } from "zod";
import { isHookNodeAccessibleToPage } from "../hookHelpers";
import {
  baseEdgeEndpointSchema,
  defineEdgeTool,
  pickDefinedEdgeData,
} from "./registry";

export const hookReferenceEdgeEntry = defineEdgeTool({
  kind: "hook_reference",
  name: "connect_hook_edge",
  description:
    "Wire a shared App/Zone HookNode item (`hook-out-<hookId>`) to a WebPage section (`section-hook-in:<sectionId>:<hookId>`) or page (`page-in`), or between hooks/stores. Automatically syncs `section.hookRefs` when targeting a WebPage section.",
  edgeTypes: [
    BACKEND_EDGE_HOOK_REFERENCE,
    BACKEND_EDGE_CONNECTION,
    BACKEND_EDGE_REFERENCE,
  ],
  requireAnyNodeTypes: ["hook"],
  schema: z.object({
    ...baseEdgeEndpointSchema,
    hookId: z
      .string()
      .optional()
      .describe("Hook item ID inside HookNode.data.reactHooks[]"),
    hookName: z
      .string()
      .optional()
      .describe("Hook item name inside HookNode.data.reactHooks[]"),
    sectionId: z
      .string()
      .optional()
      .describe("Target WebPage section ID to add to section.hookRefs and wire section-hook-in"),
    sectionName: z
      .string()
      .optional()
      .describe("Target WebPage section name to resolve sectionId"),
    label: z.string().optional(),
  }),
  beforeConnect: ({
    input,
    nodes,
    edges,
    sourceNode,
    targetNode,
    sourceHandle,
    targetHandle,
  }) => {
    const sType = sourceNode.type || "";
    const tType = targetNode.type || "";
    let effSourceHandle = sourceHandle;
    let effTargetHandle = targetHandle;

    if (sType !== "hook" || tType !== "webPage") {
      return {
        valid: true,
        sourceHandle: effSourceHandle,
        targetHandle: effTargetHandle,
      };
    }

    const access = isHookNodeAccessibleToPage(sourceNode, targetNode, nodes, edges);
    if (!access.allowed) {
      return {
        valid: false,
        error: "hook_scope_mismatch",
        message: access.reason,
      };
    }

    const hooks: HookItem[] = Array.isArray(sourceNode.data?.reactHooks)
      ? (sourceNode.data.reactHooks as HookItem[])
      : [];
    const parsedSource = parseHookHandleId(effSourceHandle);
    const parsedTargetSecHook = parseSectionHookInHandle(effTargetHandle);

    const targetHookId =
      parsedSource?.hookId || input.hookId || parsedTargetSecHook?.hookId;
    const matchedHook =
      (targetHookId ? hooks.find((h) => h.id === targetHookId) : undefined) ??
      (input.hookName
        ? hooks.find(
            (h) =>
              h.name.trim().toLowerCase() === input.hookName!.trim().toLowerCase(),
          )
        : undefined) ??
      (hooks.length === 1 ? hooks[0] : undefined);

    if (!matchedHook) {
      return {
        valid: false,
        error: "missing_hook_item",
        message: `Could not resolve hook item on HookNode "${sourceNode.id}". Provide \`hookId\`, \`hookName\`, or \`sourceHandle: "hook-out-<hookId>"\`.`,
      };
    }

    effSourceHandle = getHookOutHandle(matchedHook.id);

    const rawSections = Array.isArray(targetNode.data?.sections)
      ? (targetNode.data.sections as Array<Record<string, unknown>>)
      : [];
    const requestedSectionId = parsedTargetSecHook?.sectionId || input.sectionId;
    const matchedSection =
      (requestedSectionId
        ? rawSections.find((s) => s?.id === requestedSectionId)
        : undefined) ??
      (input.sectionName
        ? rawSections.find(
            (s) =>
              typeof s?.name === "string" &&
              s.name.trim().toLowerCase() ===
                input.sectionName!.trim().toLowerCase(),
          )
        : undefined);

    const resolvedSectionId =
      typeof matchedSection?.id === "string" ? matchedSection.id : undefined;

    let extraNodePatches:
      | Array<{ nodeId: string; dataPatch: Record<string, unknown> }>
      | undefined;

    if (resolvedSectionId) {
      effTargetHandle = getSectionHookInHandle(resolvedSectionId, matchedHook.id);
      const existingRefs = Array.isArray(matchedSection?.hookRefs)
        ? (matchedSection.hookRefs as Array<Record<string, unknown>>)
        : [];
      const refEntry = {
        hookNodeId: sourceNode.id,
        hookId: matchedHook.id,
        hookName: matchedHook.name,
        hookType: matchedHook.hookType,
        hookScope: access.scope,
      };
      const already = existingRefs.some(
        (r) => r.hookNodeId === sourceNode.id && r.hookId === matchedHook.id,
      );
      const nextRefs = already
        ? existingRefs.map((r) =>
            r.hookNodeId === sourceNode.id && r.hookId === matchedHook.id
              ? refEntry
              : r,
          )
        : [...existingRefs, refEntry];
      const nextSections = rawSections.map((s) =>
        s?.id === resolvedSectionId ? { ...s, hookRefs: nextRefs } : s,
      );
      extraNodePatches = [
        {
          nodeId: targetNode.id,
          dataPatch: { sections: nextSections },
        },
      ];
    } else if (!effTargetHandle) {
      effTargetHandle = WEB_PAGE_IN_HANDLE;
    }

    return {
      valid: true,
      sourceHandle: effSourceHandle,
      targetHandle: effTargetHandle,
      extraEdgeData: pickDefinedEdgeData({
        hookId: matchedHook.id,
        hookName: matchedHook.name,
        hookType: matchedHook.hookType,
        hookScope: access.scope,
        sectionId: resolvedSectionId,
      }),
      ...(extraNodePatches ? { extraNodePatches } : {}),
    };
  },
  extractEdgeData: (input) =>
    pickDefinedEdgeData({
      hookId: input.hookId,
      hookName: input.hookName,
      sectionId: input.sectionId,
      label: input.label,
    }),
  formatLog: (args) => {
    const src = typeof args.sourceNodeId === "string" ? args.sourceNodeId : "hook";
    const tgt = typeof args.targetNodeId === "string" ? args.targetNodeId : "page";
    return `Hook Wire: ${src} -> ${tgt}`;
  },
});

export const connectHookEdgeTool = hookReferenceEdgeEntry.tool;
