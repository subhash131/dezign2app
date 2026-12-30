import React from "react";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { NodeProps } from "@xyflow/react";
import type { BackendNode } from "@/types/canvas";

vi.mock("@xyflow/react", () => ({
  Handle: ({ id }: { id?: string }) => <div data-testid={`handle-${id}`} />,
  Position: { Left: "left", Right: "right", Top: "top", Bottom: "bottom" },
  useUpdateNodeInternals: () => vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

vi.mock("../../../common", async () => {
  const actual = await vi.importActual<typeof import("../../../common")>("../../../common");
  return {
    ...actual,
    NodeHeader: ({ title }: { title: string }) => <div>{title}</div>,
    EndpointList: () => <div data-testid="endpoint-list" />,
    MessagingResourceList: () => <div data-testid="messaging-list" />,
    useSimulationNodeState: () => null,
    getSimulationNodeBorderClass: () => "",
  };
});

vi.mock("../ServiceWebSocketList", () => ({
  ServiceWebSocketList: () => null,
}));

vi.mock("../ServiceWebRtcList", () => ({
  ServiceWebRtcList: () => null,
}));

import { ServiceNode } from "../ServiceNode";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";

beforeAll(() => {
  const storageMap = new Map<string, string>();
  const storageMock = {
    getItem: (k: string) => storageMap.get(k) ?? null,
    setItem: (k: string, v: string) => storageMap.set(k, String(v)),
    removeItem: (k: string) => storageMap.delete(k),
    clear: () => storageMap.clear(),
    key: (i: number) => Array.from(storageMap.keys())[i] ?? null,
    get length() {
      return storageMap.size;
    },
  };
  Object.defineProperty(window, "localStorage", {
    value: storageMock,
    configurable: true,
  });
  Object.defineProperty(globalThis, "localStorage", {
    value: storageMock,
    configurable: true,
  });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ value: "" }),
    }),
  );
});

describe("ServiceNode auto-import of .env keys and values from LangGraphCanvasLLMNode config", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("auto-imports keys and values from connected LangGraph custom LLM config and replaces stale placeholder URLs", async () => {
    // Simulate stale placeholder previously stored for FREEAI_BASE_URL
    window.localStorage.setItem("dezign2app_env_FREEAI_BASE_URL", "http://localhost:8080");

    const lgNode: BackendNode = {
      id: "lg-agent-1",
      type: "langgraph",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "LangGraph Agent",
        customLlmNodes: [
          {
            id: "llm-freeai",
            label: "freeai",
            provider: "custom",
            model: "auto/coding:free",
            baseUrl: "https://www.freeai.com/api/v1",
            apiKeyHeader: "Bearer sk-freeai-real-key",
          },
        ],
      },
    };

    const serviceNode: BackendNode = {
      id: "service-api-1",
      type: "service",
      position: { x: 400, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Chat API Service",
        port: "8080",
        envVars: [
          { id: "srv-port", name: "PORT" },
          { id: "srv-node-env", name: "NODE_ENV" },
        ],
      },
    };

    useBackendCanvasStore.setState({
      nodes: [lgNode, serviceNode],
      edges: [
        {
          id: "edge-lg-srv",
          source: lgNode.id,
          target: serviceNode.id,
          type: "connection",
          fractionalIndex: "a0",
        },
      ],
      endpoints: [
        {
          id: "ep-chat",
          nodeId: serviceNode.id,
          name: "/api/chat",
          type: "POST",
          pipelineSteps: [
            {
              id: "step-1",
              name: "Invoke Agent",
              type: "langgraph_invoke",
              enabled: true,
              langGraphTargetNodeId: lgNode.id,
            },
          ],
        },
      ],
      events: [],
    });

    const props: NodeProps<BackendNode> = {
      id: serviceNode.id,
      data: serviceNode.data,
      selected: false,
    };

    const { rerender } = render(<ServiceNode {...props} />);

    await waitFor(() => {
      const updatedSrv = useBackendCanvasStore
        .getState()
        .nodes.find((n) => n.id === serviceNode.id);
      const envNames = (updatedSrv?.data?.envVars || []).map((v) => v.name);
      expect(envNames).toContain("CUSTOM_LLM_API_KEY");
      expect(envNames).toContain("FREEAI_BASE_URL");
    });

    const updatedService = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === serviceNode.id)!;
    rerender(
      <ServiceNode
        id={serviceNode.id}
        data={updatedService.data}
        selected={false}
      />,
    );

    // Expand Environment Variables (.env) drawer on ServiceNode
    fireEvent.click(screen.getByText("Environment Variables (.env)"));

    // Click FREEAI_BASE_URL to reveal its imported secret input
    fireEvent.click(screen.getByText("FREEAI_BASE_URL"));
    await waitFor(() => {
      expect(
        screen.getByDisplayValue("https://www.freeai.com/api/v1"),
      ).toBeInTheDocument();
    });

    // Click CUSTOM_LLM_API_KEY to reveal its imported API key
    fireEvent.click(screen.getByText("CUSTOM_LLM_API_KEY"));
    await waitFor(() => {
      expect(screen.getByDisplayValue("sk-freeai-real-key")).toBeInTheDocument();
    });

    expect(window.localStorage.getItem("dezign2app_env_FREEAI_BASE_URL")).toBe(
      "https://www.freeai.com/api/v1",
    );
    expect(window.localStorage.getItem("dezign2app_env_CUSTOM_LLM_API_KEY")).toBe(
      "sk-freeai-real-key",
    );
  });
});
