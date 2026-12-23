import type { StudioFrameNode, StudioNode } from "@workspace/canvas";
import type { StudioPlaceholderFinding } from "./types";

const DEFAULT_PLACEHOLDER_TEXTS = new Set([
  "card title",
  "card description",
  "card content",
  "card footer",
  "add your card content here. edit this text or drop components into the body.",
  "description text here.",
  "fill in details",
  "no items yet",
  "create your first item to get started.",
  "heads up!",
  "you can add components and dependencies to your app using the cli.",
  "alert description",
  "configure this overlay in the studio sub-artboard.",
  "configure your sheet content and actions here.",
  "set your daily activity goal or add quick actions.",
  "make changes here. click save when you're done.",
  "the react framework – created and maintained by @vercel.",
  "add a dark mode toggle to the settings page.",
  "next-themes is already set up, so i added a modetoggle.",
  "hello! how can i help?",
]);

const DEFAULT_COMPONENT_PLACEHOLDER_LABELS: Readonly<
  Record<string, ReadonlySet<string>>
> = {
  "card-title": new Set(["card title"]),
  "card-description": new Set(["card description"]),
  "card-content": new Set(["card content"]),
  "card-footer": new Set(["card footer"]),
  "popover-title": new Set(["title"]),
  "popover-description": new Set(["description text here."]),
  "overlay-title": new Set([
    "title",
    "dialog title",
    "sheet title",
    "drawer title",
  ]),
  "overlay-description": new Set(["description text here."]),
  "alert-title": new Set(["heads up!"]),
  "alert-description": new Set(["alert description"]),
};

function containsChildrenSlot(node: StudioNode): boolean {
  if (node.nodeType === "children-slot") return true;
  if (node.nodeType === "frame") {
    return node.children.some((c) => containsChildrenSlot(c));
  }
  if (node.nodeType === "component" && node.slots) {
    return Object.values(node.slots).some((s) => containsChildrenSlot(s));
  }
  return false;
}

/**
 * Finds auto-seeded default placeholder nodes (e.g. "Card Title",
 * "Add your card content here...", default card "Action" buttons, etc.)
 * introduced by `buildDefaultStudioNode` so the verifier can ensure the builder
 * edits or removes them before completing a turn.
 */
export function findDefaultPlaceholderNodes(
  root: StudioFrameNode | null | undefined,
): StudioPlaceholderFinding[] {
  if (!root) return [];
  const findings: StudioPlaceholderFinding[] = [];

  const record = (
    node: StudioNode & { nodeType: "component" },
    slotPath: string,
    value: string,
  ) => {
    findings.push({
      nodeId: node.id,
      name: node.name,
      componentType: node.componentType,
      slotPath,
      value,
    });
  };

  const visit = (
    node: StudioNode,
    path: string,
    parentComponentType?: string,
    parentSlotKey?: string,
  ) => {
    if (node.nodeType === "frame") {
      const nextPath = path ? `${path} > ${node.name}` : node.name;
      for (const child of node.children) {
        visit(child, nextPath, parentComponentType, parentSlotKey);
      }
      return;
    }

    if (node.nodeType !== "component") return;

    const currentPath = path ? `${path} > ${node.name}` : node.name;
    const rawLabel = (node.label ?? "").trim();
    const labelKey = rawLabel.toLowerCase();
    const staticTextBinding =
      node.bindings?.text?.kind === "static" &&
      typeof node.bindings.text.value === "string"
        ? node.bindings.text.value.trim()
        : "";
    const bindingKey = staticTextBinding.toLowerCase();

    const typeSpecific =
      DEFAULT_COMPONENT_PLACEHOLDER_LABELS[node.componentType];
    const isDefaultActionButton =
      node.componentType === "button" &&
      labelKey === "action" &&
      (node.id.endsWith("-hdr-action-btn") ||
        node.id.endsWith("-footer-action") ||
        parentComponentType === "card-action" ||
        (parentComponentType === "card" && parentSlotKey === "footer"));

    if (isDefaultActionButton) {
      record(node, currentPath, rawLabel || "Action");
    } else if (bindingKey && DEFAULT_PLACEHOLDER_TEXTS.has(bindingKey)) {
      record(node, currentPath, staticTextBinding);
    } else if (
      labelKey &&
      (DEFAULT_PLACEHOLDER_TEXTS.has(labelKey) || typeSpecific?.has(labelKey))
    ) {
      record(node, currentPath, rawLabel);
    }

    if (node.slots) {
      for (const [slotKey, slotFrame] of Object.entries(node.slots)) {
        visit(
          slotFrame,
          `${currentPath} [${slotKey}]`,
          node.componentType,
          slotKey,
        );
      }
    }
  };

  visit(root, "");
  return findings;
}

/**
 * Deterministic structural checks for a Studio v2 tree after edits.
 */
export function auditStudioTreeInvariants(
  root: StudioFrameNode | null | undefined,
  isLayout: boolean,
): string[] {
  const warnings: string[] = [];
  if (!root) {
    warnings.push("Studio root frame is missing or could not be loaded.");
    return warnings;
  }
  if (root.nodeType !== "frame") {
    warnings.push("Studio root node must be a frame.");
  }
  if (isLayout && !containsChildrenSlot(root)) {
    warnings.push(
      "Layout node is missing a required `children-slot` node. Restore a `nodeType: 'children-slot'` child.",
    );
  }
  return warnings;
}
