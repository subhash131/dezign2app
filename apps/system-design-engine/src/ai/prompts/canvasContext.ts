import type { CanvasContextReference } from "@workspace/types";

/**
 * Returns true when `canvasStateContext` describes at least one existing node
 * on the live canvas rather than an empty-canvas placeholder.
 */
export function hasLiveCanvasState(canvasStateContext?: string): boolean {
  const trimmed = canvasStateContext?.trim();
  if (!trimmed) return false;
  return !/canvas is (?:currently )?empty|\(0 nodes,\s*0 edges\)|no backend nodes/i.test(
    trimmed,
  );
}

/**
 * Formats a bounded prompt section describing the live canvas when present.
 */
export function formatLiveCanvasBlock(
  canvasStateContext: string | undefined,
  heading: string,
  maxChars = 4000,
): string {
  if (!hasLiveCanvasState(canvasStateContext)) return "";
  const trimmed = canvasStateContext!.trim();
  const body =
    trimmed.length > maxChars ? `${trimmed.slice(0, maxChars)}\n...` : trimmed;
  return `\n\n${heading}:\n${body}`;
}

/**
 * Formats user-selected @-mentioned entities with exact IDs and names so the model
 * targets those entities directly without guessing or searching the whole canvas.
 */
export function formatReferencedEntitiesBlock(
  references: readonly CanvasContextReference[] | undefined,
): string {
  if (!references || references.length === 0) return "";
  const lines = references.map((ref) => {
    switch (ref.kind) {
      case "node":
        return `- [node] "${ref.name}" (id="${ref.id}", nodeType="${ref.nodeType}")`;
      case "endpoint":
        return `- [endpoint] "${ref.name}" (id="${ref.id}", parentNodeId="${ref.parentNodeId}", parentNodeName="${ref.parentNodeName}")`;
      case "event":
        return `- [event] "${ref.name}" (id="${ref.id}", parentNodeId="${ref.parentNodeId}", parentNodeName="${ref.parentNodeName}"${ref.variant ? `, variant="${ref.variant}"` : ""})`;
      case "testCase":
        return `- [testCase] "${ref.name}" (id="${ref.id}"${ref.targetNodeId ? `, targetNodeId="${ref.targetNodeId}"` : ""})`;
      case "identityProvider":
        return `- [identityProvider] "${ref.name}" (id="${ref.id}", parentNodeId="${ref.parentNodeId}", parentNodeName="${ref.parentNodeName}")`;
      case "subItem":
        return `- [subItem:${ref.subKind}] "${ref.path}" (id="${ref.id}", name="${ref.name}", parentNodeId="${ref.parentNodeId}", parentNodeName="${ref.parentNodeName}"${ref.ancestorIds?.length ? `, ancestorIds=${JSON.stringify(ref.ancestorIds)}` : ""})`;
    }
  });
  return `\n\nUSER-REFERENCED TARGET ENTITIES (apply the user's message intent to each reference: edit/extend it in place when the request targets that node or sub-item, wire/integrate with it when referenced as a dependency/destination, or use it as reference context when creating a separate new component; when deleting/removing a [subItem:*], [endpoint], [event], or [identityProvider], NEVER delete its \`parentNodeId\` node — remove ONLY that targeted sub-item inside the parent node):\n${lines.join("\n")}`;
}
