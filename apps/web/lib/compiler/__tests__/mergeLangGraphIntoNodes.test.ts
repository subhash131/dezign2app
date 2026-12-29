import { describe, expect, it } from "vitest";
import {
  buildLangGraphData,
  splitLangGraphNodeData,
  type LangGraphToolDefinition,
} from "@workspace/canvas";
import { compileMonorepo } from "@/lib/compiler";
import { mergeLangGraphBundlesIntoNodes } from "@/lib/compiler/mergeLangGraphIntoNodes";
import type { BackendEdge, BackendNode } from "@/types/canvas";

describe("mergeLangGraphIntoNodes + compileMonorepo", () => {
  it("produces identical compiled LangGraph files for embedded and normalized studio nodes", () => {
    const toolTicket: LangGraphToolDefinition = {
      id: "tool_ticket",
      toolId: "tool_ticket",
      label: "Fetch Ticket",
      name: "fetchTicket",
      description: "Fetches ticket details",
      source: "inline",
      functionBody: "return { id: input.ticketId, status: 'open' };",
      inputFields: [{ id: "param_1", name: "ticketId", type: "string", required: true }],
    };
    const built = buildLangGraphData({
      label: "Support Agent",
      description: "Automated ticket triage",
      provider: "openai",
      model: "gpt-4o-mini",
      systemPrompt: "Respond concisely.",
      checkpointer: "memory",
      graphSteps: [
        { id: "step_llm", name: "Triage", type: "llm_call" },
        { id: "step_tool", name: "Fetch", type: "tool_node", tools: ["tool_ticket"] },
      ],
      graphEdges: [
        {
          id: "e1",
          source: "START",
          targets: [{ id: "step_llm", kind: "step" }],
          isDefault: true,
        },
        {
          id: "e2",
          source: "step_llm",
          targets: [{ id: "step_tool", kind: "step" }],
          isDefault: true,
        },
        {
          id: "e3",
          source: "step_tool",
          targets: [{ id: "END", kind: "end" }],
          isDefault: true,
        },
      ],
    });
    const {
      version: _dropVersion,
      toolDefinitions: _dropTools,
      middlewareDefinitions: _dropMw,
      memoryDefinitions: _dropMem,
      agentDefinitions: _dropAgents,
      ...restBuilt
    } = built;
    void _dropVersion;
    void _dropTools;
    void _dropMw;
    void _dropMem;
    void _dropAgents;

    const embeddedData: BackendNode["data"] = {
      ...restBuilt,
      toolDefinitions: [toolTicket],
      middlewareDefinitions: [],
      memoryDefinitions: [],
      agentDefinitions: [],
    };

    const embeddedNode: BackendNode = {
      id: "lg_1",
      type: "langgraph",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: embeddedData,
    };

    const serviceNode: BackendNode = {
      id: "svc_1",
      type: "service",
      position: { x: 300, y: 0 },
      fractionalIndex: "a1",
      data: { label: "API Service", techStack: "express" },
    };

    const edges: BackendEdge[] = [];

    const { slimData, bundle } = splitLangGraphNodeData("lg_1", embeddedData);
    const slimNode: BackendNode = {
      ...embeddedNode,
      data: {
        ...slimData,
        studioNormalized: true,
      },
    };

    const normalizedMerged = mergeLangGraphBundlesIntoNodes(
      [slimNode, serviceNode],
      { lg_1: bundle },
    );

    const embeddedCompiled = compileMonorepo(
      [embeddedNode, serviceNode],
      [],
      [],
      edges,
      [],
      "Parity Project",
    );
    const normalizedCompiled = compileMonorepo(
      normalizedMerged,
      [],
      [],
      edges,
      [],
      "Parity Project",
    );

    const normalizeFiles = (
      files: Array<{ filename: string; content: string }>,
    ) =>
      files
        .filter((f) => f.filename.includes("support-agent") || f.filename.includes("lg"))
        .sort((a, b) => a.filename.localeCompare(b.filename));

    expect(normalizeFiles(normalizedCompiled.files)).toEqual(
      normalizeFiles(embeddedCompiled.files),
    );
    expect(
      normalizedCompiled.files.some((f) => f.content.includes("fetchTicket")),
    ).toBe(true);
  });
});
