import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import React from "react";
import { render, act, screen, fireEvent } from "@testing-library/react";
import type { NodeProps } from "@xyflow/react";
import { EmailNode } from "../EmailNode";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { BackendNode } from "@/types/canvas";
import { saveLocalEnvVariable } from "@/lib/utils/localEnvSync";

vi.mock("@xyflow/react", () => ({
  Handle: ({ id, ...rest }: any) => (
    <div data-testid={`handle-${id}`} data-handle-id={id} {...rest} />
  ),
  Position: { Left: "left", Right: "right", Top: "top", Bottom: "bottom" },
}));

vi.mock("sonner", () => ({
  toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

vi.mock("../../../common", () => ({
  NodeHeader: ({ title }: { title: string }) => <div>{title}</div>,
  EmailTemplateList: () => <div data-testid="email-template-list" />,
  EmailWebhookList: () => <div data-testid="email-webhook-list" />,
  LocalTextarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => (
    <textarea {...props} />
  ),
}));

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
});

describe("EmailNode", () => {
  const baseNode: BackendNode = {
    id: "email-1",
    type: "email",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "Resend Email",
      provider: "resend",
      version: "v6",
    },
  };

  beforeEach(() => {
    window.localStorage.clear();
    useBackendCanvasStore.setState({
      nodes: [baseNode],
      edges: [],
      endpoints: [],
      activeConfigItem: null,
    });
  });

  const renderEmailNode = (node: BackendNode = baseNode) => {
    const props = {
      id: node.id,
      data: node.data,
      selected: false,
      type: "email",
      zIndex: 0,
      isConnectable: true,
      positionAbsoluteX: 0,
      positionAbsoluteY: 0,
      dragging: false,
    } as unknown as NodeProps<BackendNode>;
    return render(<EmailNode {...props} />);
  };

  it("shows an error alert when the Resend API key is unconfigured and clears it once saved", async () => {
    renderEmailNode();

    const alertEl = screen.getByRole("alert");
    expect(alertEl.textContent).toContain("RESEND_API_KEY");

    await act(async () => {
      await saveLocalEnvVariable("RESEND_API_KEY", "re_test_123456");
    });

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("checks the custom apiKeyEnv variable when specified and opens EmailConfig on alert click", async () => {
    const customNode: BackendNode = {
      ...baseNode,
      data: {
        ...baseNode.data,
        apiKeyEnv: "CUSTOM_RESEND_KEY",
      },
    };
    useBackendCanvasStore.setState({ nodes: [customNode] });

    renderEmailNode(customNode);

    const alertEl = screen.getByRole("alert");
    expect(alertEl.textContent).toContain("CUSTOM_RESEND_KEY");

    fireEvent.click(alertEl);
    expect(useBackendCanvasStore.getState().activeConfigItem).toEqual({
      type: "email",
      id: "email-1",
      nodeId: "email-1",
    });

    await act(async () => {
      await saveLocalEnvVariable("CUSTOM_RESEND_KEY", "re_custom_999");
    });

    expect(screen.queryByRole("alert")).toBeNull();
  });
});
