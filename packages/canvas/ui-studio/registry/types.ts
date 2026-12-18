import type {
  ComponentBindingType,
  InteractionKind,
  StackTier,
} from "../../types/simulation";

export type LegoPaletteCategory =
  | "form"
  | "display"
  | "layout"
  | "overlay"
  | "navigation"
  | "ai";

export interface LegoToolGroup {
  id: string;
  label: string;
}

export interface LegoComponentSpec {
  type: ComponentBindingType;
  label: string;
  description: string;
  category: LegoPaletteCategory;
  toolGroup?: LegoToolGroup;
  defaultGrid: { colSpan: number; rowSpan: number };
  isContainer: boolean;
  defaultInteractionKind: InteractionKind;
  defaultStackTier: StackTier;
  shadcnImport: string;
  supportedVariants: string[];
}

export const LEGO_PALETTE_CATEGORIES: Array<{
  id: LegoPaletteCategory;
  label: string;
}> = [
  { id: "layout", label: "Layout & Containers" },
  { id: "form", label: "Inputs & Actions" },
  { id: "display", label: "Data & Display" },
  { id: "overlay", label: "Overlays & Modals" },
  { id: "navigation", label: "Navigation" },
  { id: "ai", label: "AI Elements" },
];
