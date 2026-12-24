import { describe, it, expect } from "vitest";
import { frontendActionStepConvexValidator } from "../schema/validators/frontendSteps";
import { upsertBackendEdge } from "../canvas/edges";

describe("convex analyzer check", () => {
  it("loads frontendActionStepConvexValidator and edges", () => {
    expect(frontendActionStepConvexValidator).toBeDefined();
    expect(upsertBackendEdge).toBeDefined();
  });
});
