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
