import { describe, expect, it } from "vitest";
import {
  SERVICE_SUBAGENT_CONFIGS,
  SERVICE_SUBAGENT_KINDS,
  getServiceSubagentPromptAndTools,
  planServiceSubagents,
} from "../agent/nodes/serviceSubagents";
import { resolveStudioSubagentScope } from "../ui-agent/studioDesign/nodes/builder";
import { formatFilteredComponentCatalog } from "../ui-agent/componentRegistry";

describe("serviceSubagents", () => {
  it("defines 3 focused service subagents", () => {
    expect(SERVICE_SUBAGENT_KINDS).toEqual([
      "serviceShell",
      "endpointContracts",
      "endpointPipelines",
    ]);
    expect(SERVICE_SUBAGENT_CONFIGS.serviceShell.tools.length).toBe(4);
    expect(SERVICE_SUBAGENT_CONFIGS.endpointContracts.tools.length).toBe(2);
    expect(SERVICE_SUBAGENT_CONFIGS.endpointPipelines.tools.length).toBe(2);
  });

  it("plans only pipeline subagent for pipeline-only instructions", () => {
    const planned = planServiceSubagents({
      instruction: "Update db_operation and return_response in pipelineSteps",
    });
    expect(planned).toEqual(["endpointPipelines"]);
  });

  it("plans all 3 subagents for broad service creation", () => {
    const planned = planServiceSubagents({
      instruction: "Build the billing backend service",
    });
    expect(planned).toEqual([
      "serviceShell",
      "endpointContracts",
      "endpointPipelines",
    ]);
  });

  it("combines prompt and deduplicated tools via getServiceSubagentPromptAndTools", () => {
    const res = getServiceSubagentPromptAndTools([
      "endpointContracts",
      "endpointPipelines",
    ]);
    const names = res.tools.map((t) => t.name);
    expect(names).toContain("upsert_service_endpoint");
    expect(names).toContain("upsert_endpoint_pipeline_steps");
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("studioBuilderAgent subagent scoping", () => {
  it("scopes theme-only tasks to studioThemeAgent without catalog", () => {
    const scope = resolveStudioSubagentScope(
      "Change primary color to indigo and enable dark mode",
    );
    expect(scope.subagentName).toBe("studioThemeAgent");
    expect(scope.tools.map((t) => t.name)).toEqual([
      "upsert_studio_theme_and_components",
    ]);
    expect(scope.includeTheme).toBe(true);
    expect(scope.includeTree).toBe(false);
    expect(scope.omitCatalog).toBe(true);
  });

  it("scopes layout-only tasks to studioLayoutAgent", () => {
    const scope = resolveStudioSubagentScope(
      "Reorder the card inside the stack-v frame and add padding",
    );
    expect(scope.subagentName).toBe("studioLayoutAgent");
    expect(scope.tools.map((t) => t.name)).toEqual([
      "inspect_studio_tree",
      "upsert_studio_tree",
      "mutate_studio_node",
    ]);
    expect(scope.includeTheme).toBe(false);
    expect(scope.includeSections).toBe(false);
  });
});

describe("uiCodeGenerator filtered catalog", () => {
  it("filters @workspace/ui catalog to matched components", () => {
    const filtered = formatFilteredComponentCatalog(
      "Add a Button and Card with Input fields",
    );
    expect(filtered).toContain("Filtered Monorepo Design System Components");
    expect(filtered).toContain("**Button**");
    expect(filtered).toContain("**Card**");
    expect(filtered).toContain("**Input**");
  });
});
