import { z } from "zod";
import { MessagesAnnotation, Annotation } from "@langchain/langgraph";
import type {
  ArchitectDispatchStepRecord,
  CanvasContextReference,
  SpecialistTaskSpec,
  VerificationResultSummary,
} from "@workspace/types";

export const GraphAnnotation = Annotation.Root({
  ...MessagesAnnotation.spec,
  projectId: Annotation<string>(),
  convexUrl: Annotation<string>(),
  token: Annotation<string>(),
  viewportCenter: Annotation<{ x: number; y: number }>(),
  intent: Annotation<string>(),
  canvasStateContext: Annotation<string>(),
  referencedEntities: Annotation<CanvasContextReference[]>({
    reducer: (_, y) => y,
    default: () => [],
  }),
  phase: Annotation<number>({
    reducer: (_, y) => y,
    default: () => 1,
  }),
  planMode: Annotation<boolean>({
    reducer: (_, y) => y,
    default: () => false,
  }),
  priorPhasesContext: Annotation<string>({
    reducer: (_, y) => y,
    default: () => "",
  }),
  toolCallCount: Annotation<number>({
    reducer: (x, y) => x + y,
    default: () => 0,
  }),
  requirements: Annotation<{
    functional: string[];
    nonFunctional: string[];
    assumptions: string[];
    status: "pending" | "confirmed";
  }>({
    reducer: (_, y) => y, // last-write-wins — this is a snapshot, not something to accumulate
    default: () => ({
      functional: [],
      nonFunctional: [],
      assumptions: [],
      status: "pending",
    }),
  }),
  implementationPlan: Annotation<{
    content: string;
    status:
      | "none"
      | "proposed"
      | "approved"
      | "schema_built"
      | "schema_approved"
      | "nodes_built"
      | "nodes_approved"
      | "edges_built";
  }>({
    reducer: (_, y) => y,
    default: () => ({ content: "", status: "none" }),
  }),
  // Per-turn classifier signals, consumed immediately by routing — not meant to
  // carry meaning across turns the way requirements/implementationPlan do.
  readyForRequirementsSync: Annotation<boolean>({
    reducer: (_, y) => y,
    default: () => false,
  }),
  planDecision: Annotation<"approve" | "revise" | "not_applicable">({
    reducer: (_, y) => y,
    default: () => "not_applicable",
  }),
  directCanvasEdit: Annotation<boolean>({
    reducer: (_, y) => y,
    default: () => false,
  }),
  askBeforeSpecOrPlanEdit: Annotation<boolean>({
    reducer: (_, y) => y,
    default: () => false,
  }),
  activeBuilder: Annotation<string>({
    reducer: (_, y) => y,
    default: () => "",
  }),
  specialistQueue: Annotation<SpecialistTaskSpec[]>({
    reducer: (_, y) => y,
    default: () => [],
  }),
  activeSpecialistTask: Annotation<SpecialistTaskSpec | null>({
    reducer: (_, y) => y,
    default: () => null,
  }),
  architectAction: Annotation<"dispatch" | "verify" | "idle">({
    reducer: (_, y) => y,
    default: () => "idle",
  }),
  architectDispatchCount: Annotation<number>({
    reducer: (_, y) => y,
    default: () => 0,
  }),
  completedSpecialistSteps: Annotation<ArchitectDispatchStepRecord[]>({
    reducer: (_, y) => y,
    default: () => [],
  }),
  frontendToolTurns: Annotation<number>({
    reducer: (x, y) => x + y,
    default: () => 0,
  }),
  backendToolTurns: Annotation<number>({
    reducer: (x, y) => x + y,
    default: () => 0,
  }),
  clientStateToolTurns: Annotation<number>({
    reducer: (x, y) => x + y,
    default: () => 0,
  }),
  verifyRetries: Annotation<number>({
    reducer: (x, y) => x + y,
    default: () => 0,
  }),
  lastVerifyToolCallCount: Annotation<number>({
    reducer: (_, y) => y,
    default: () => 0,
  }),
  verificationResult: Annotation<VerificationResultSummary>({
    reducer: (_, y) => y,
    default: () => ({
      passed: false,
      canRetry: false,
      missingItems: [],
      auditWarnings: [],
      summary: "",
    }),
  }),
});

export const requirementsSchema = z.object({
  functional: z.array(z.string()),
  nonFunctional: z.array(z.string()),
  assumptions: z.array(z.string()),
});

export type RequirementsState = (typeof GraphAnnotation.State)["requirements"];
export type ImplementationPlanState =
  (typeof GraphAnnotation.State)["implementationPlan"];

export const DEFAULT_REQUIREMENTS: RequirementsState = {
  functional: [],
  nonFunctional: [],
  assumptions: [],
  status: "pending",
};

export const DEFAULT_PLAN: ImplementationPlanState = {
  content: "",
  status: "none",
};
