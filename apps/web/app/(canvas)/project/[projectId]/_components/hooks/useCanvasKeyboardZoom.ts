import { useEffect } from "react";
import { useReactFlow } from "@xyflow/react";

export interface UseCanvasKeyboardZoomOptions {
  fitViewNodes?: { id: string }[];
  padding?: number;
  maxZoom?: number;
}

/**
 * Keyboard shortcuts (Ctrl/Cmd +, -, 0) for smooth animated canvas zooming and fit-view.
 */
export function useCanvasKeyboardZoom(options?: UseCanvasKeyboardZoomOptions) {
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  const fitViewNodes = options?.fitViewNodes;
  const padding = options?.padding ?? 0.35;
  const maxZoom = options?.maxZoom ?? 0.65;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl =
        typeof document !== "undefined" ? document.activeElement : null;
      if (
        activeEl instanceof HTMLElement &&
        (activeEl.tagName === "INPUT" ||
          activeEl.tagName === "TEXTAREA" ||
          activeEl.tagName === "SELECT" ||
          activeEl.isContentEditable ||
          Boolean(
            activeEl.closest(
              "input, textarea, select, [contenteditable='true'], [role='textbox'], [role='combobox'], [data-inspector], .inspector-sidebar, .nodrag",
            ),
          ))
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        zoomIn({ duration: 250 });
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "-" || e.key === "_")) {
        e.preventDefault();
        zoomOut({ duration: 250 });
      } else if ((e.ctrlKey || e.metaKey) && e.key === "0") {
        e.preventDefault();
        fitView({
          nodes:
            fitViewNodes && fitViewNodes.length > 0 ? fitViewNodes : undefined,
          duration: 350,
          padding,
          maxZoom,
        });
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [zoomIn, zoomOut, fitView, fitViewNodes, padding, maxZoom]);
}
