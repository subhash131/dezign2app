import type { LegoComponentSpec } from "./types";

export const AI_COMPONENT_SPECS: Record<string, LegoComponentSpec> = {
  chat: {
    type: "chat",
    label: "AI Chat Thread",
    description: "Full interactive AI chat thread with streaming & input",
    category: "ai",
    defaultGrid: { colSpan: 12, rowSpan: 8 },
    isContainer: false,
    defaultInteractionKind: "flow",
    defaultStackTier: "flow",
    shadcnImport: "@workspace/ui/components/chat",
    supportedVariants: ["default"],
  },
  "model-selector": {
    type: "model-selector",
    label: "Model Selector",
    description: "AI prompt composer with model and reasoning effort dropdown menus",
    category: "ai",
    defaultGrid: { colSpan: 8, rowSpan: 2 },
    isContainer: false,
    defaultInteractionKind: "flow",
    defaultStackTier: "flow",
    shadcnImport: "@workspace/ui/components/dropdown-menu",
    supportedVariants: ["default"],
  },
};
