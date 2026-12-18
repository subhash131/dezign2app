import { AI_COMPONENT_SPECS } from "./registry/ai";
import { DISPLAY_COMPONENT_SPECS } from "./registry/display";
import { FORM_COMPONENT_SPECS } from "./registry/form";
import { LAYOUT_COMPONENT_SPECS } from "./registry/layout";
import { NAVIGATION_COMPONENT_SPECS } from "./registry/navigation";
import { OVERLAY_COMPONENT_SPECS } from "./registry/overlay";
import type { LegoComponentSpec } from "./registry/types";

export {
  LEGO_PALETTE_CATEGORIES,
  type LegoComponentSpec,
  type LegoPaletteCategory,
  type LegoToolGroup,
} from "./registry/types";

export const LEGO_COMPONENT_REGISTRY: Record<string, LegoComponentSpec> = {
  ...LAYOUT_COMPONENT_SPECS,
  ...FORM_COMPONENT_SPECS,
  ...DISPLAY_COMPONENT_SPECS,
  ...OVERLAY_COMPONENT_SPECS,
  ...NAVIGATION_COMPONENT_SPECS,
  ...AI_COMPONENT_SPECS,
};

export function getLegoComponentSpec(type?: string): LegoComponentSpec {
  const key = (type || "button").toLowerCase();
  return LEGO_COMPONENT_REGISTRY[key] ?? LEGO_COMPONENT_REGISTRY.button!;
}
