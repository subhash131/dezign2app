import { describe, it, expect, vi } from "vitest";
import type {
  LangGraphCanvasEdge,
  LangGraphCanvasNode,
  LangGraphStateChannel,
  ToolNode,
} from "@workspace/canvas";
import { runTransformer } from "../transformerRuntime";
import { buildLLMToolDefinitions, executeConnectedToolCall } from "../toolCalling";
import { executeBrowserLangGraph } from "../browserLangGraphRunner";

vi.mock("../indexedDBCheckpointer", () => ({
  saveBrowserCheckpoint: vi.fn().mockResolvedValue(undefined),
  getLatestBrowserCheckpoint: vi.fn().mockResolvedValue(null),
}));

const clone = <T>(val: T): T =>
  val === undefined ? val : JSON.parse(JSON.stringify(val));

describe("simulation TypeScript execution", () => {
  it("runTransformer executes TypeScript transformer bodies with typed const declarations", async () => {
    const out = await runTransformer({
      name: "formatOrder",
      code: `
        const total: number = Number(price) * Number(qty);
        const label: string = \`Order:\${total}\`;
        return { total, label };
      `,
      inputs: { price: 12, qty: 3 },
      state: {},
      cloneFn: clone,
    });

    expect(out).toEqual({ total: 36, label: "Order:36" });
  });

  it("executeConnectedToolCall runs TypeScript custom_code and transformer steps", async () => {
    const transformerNode: LangGraphCanvasNode = {
      id: "tr_ts_1",
      type: "transformer",
      position: { x: 0, y: 0 },
      data: {
        label: "slugify",
        functionName: "slugify",
        scope: "global",
        isAsync: false,
        logicMode: "code",
        code: `
          const clean: string = text.trim().toLowerCase();
          return { slug: clean.replace(/\\s+/g, "-") };
        `,
      },
    } as LangGraphCanvasNode;

    const toolNode: ToolNode = {
      id: "tool_ts_1",
      type: "langgraph_tool",
      position: { x: 0, y: 0 },
      data: {
        toolId: "tool_ts_1",
        label: "make_slug",
        name: "make_slug",
        description: "Slugifies input text",
        inputFields: [{ id: "f_text", name: "text", type: "string", required: true }],
        pipelineSteps: [
          {
            id: "step_tr",
            type: "transform",
            label: "slugify",
            name: "slugify",
            enabled: true,
            outputVariable: "trOut",
            transformerNodeId: "tr_ts_1",
            inputBindings: [{ argName: "text", source: { kind: "req_body", field: "text" } }],
          },
          {
            id: "step_cc",
            type: "custom_code",
            label: "wrap",
            name: "wrap",
            enabled: true,
            outputVariable: "finalOut",
            customCode: `
              const prev: { slug: string } = steps.trOut as { slug: string };
              const prefixed: string = \`/p/\${prev.slug}\`;
              return { path: prefixed };
            `,
          },
        ],
        returnBinding: {
          argName: "returnValue",
          source: { kind: "step_output", stepId: "step_cc" },
        },
        returnType: "object",
      },
    };

    const toolDefs = buildLLMToolDefinitions([
      { id: toolNode.id, name: "make_slug", node: toolNode },
    ]);

    const record = await executeConnectedToolCall({
      toolCall: { id: "tc_1", name: "make_slug", arguments: JSON.stringify({ text: "Hello World" }) },
      toolDefs,
      state: {},
      cloneFn: clone,
      nodes: [toolNode, transformerNode],
      edges: [],
    });

    expect(record.status).toBe("success");
    expect(record.result).toEqual({ path: "/p/hello-world" });
  });

  it("executeBrowserLangGraph runs TypeScript custom_code steps, custom reducers, and input transformers", async () => {
    const nodes: LangGraphCanvasNode[] = [
      { id: "START", type: "start", position: { x: 0, y: 0 }, data: { label: "START" } },
      {
        id: "tr_input",
        type: "transformer",
        position: { x: 50, y: 0 },
        data: {
          label: "trimTopic",
          functionName: "trimTopic",
          code: `const cleaned: string = String(input).trim().toUpperCase(); return cleaned;`,
        },
      } as LangGraphCanvasNode,
      {
        id: "step_ts",
        type: "step",
        position: { x: 100, y: 0 },
        data: {
          label: "TS Step",
          stepId: "step_ts",
          stepType: "custom_code",
          customCode: {
            body: `
              const nextCount: number = Number(state.count || 0) + 5;
              return { count: nextCount };
            `,
          },
        },
      },
      { id: "END", type: "end", position: { x: 200, y: 0 }, data: { label: "END" } },
    ];

    const edges: LangGraphCanvasEdge[] = [
      { id: "e1", source: "START", target: "step_ts" },
      { id: "e2", source: "step_ts", target: "END" },
    ];

    const stateChannels: LangGraphStateChannel[] = [
      { key: "messages", type: "messages", reducer: "add_messages", defaultValue: [] },
      {
        key: "count",
        type: "number",
        reducer: "customCounter",
        defaultValue: 0,
        customReducerCode: `(prev: number, next: { action?: string; value?: number } | number): number => typeof next === "number" ? next : (prev || 0) + (next?.value ?? 0)`,
      },
      { key: "topic", type: "string", reducer: "replace", defaultValue: "" },
    ];

    const result = await executeBrowserLangGraph({
      nodes,
      edges,
      stateChannels,
      inputChannels: [
        {
          id: "in_topic",
          key: "topic",
          type: "string",
          stateChannelKey: "topic",
          transition: "transformer",
          transformerRef: "trimTopic",
        },
      ],
      inputValues: { topic: "  agents  ", messages: [{ role: "user", content: "hi" }] },
      threadId: "test-ts-sim",
    });

    expect(result.error).toBeUndefined();
    expect(result.finalState.topic).toBe("AGENTS");
    expect(result.finalState.count).toBe(5);
  });
});
