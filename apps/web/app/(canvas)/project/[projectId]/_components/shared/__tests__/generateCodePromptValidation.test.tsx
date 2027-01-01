// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { Accordion } from "@workspace/ui/components/accordion";

const { toastErrorMock, toastSuccessMock, generateCodeMock } = vi.hoisted(() => ({
  toastErrorMock: vi.fn(),
  toastSuccessMock: vi.fn(),
  generateCodeMock: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    error: toastErrorMock,
    success: toastSuccessMock,
    info: vi.fn(),
  },
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ projectId: "proj_1" }),
}));

vi.mock("../business-logic-block/hooks/useTypeScriptDiagnostics", () => ({
  useTypeScriptDiagnostics: () => ({ diagnostics: [] }),
}));

vi.mock("../business-logic-block/components/TsDiagnosticsBanner", () => ({
  TsDiagnosticsBanner: () => null,
  AuthHookTsDiagnosticsBanner: () => null,
}));

vi.mock("../business-logic-block/generator", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../business-logic-block/generator")>();
  return {
    ...actual,
    generateCodeWithAIResult: generateCodeMock,
  };
});

import { BusinessLogicBlock } from "../BusinessLogicBlock";
import { AuthHooksSection } from "../../config-sidebar/auth-config/AuthHooksSection";

describe("Generate Code prompt validation", () => {
  beforeEach(() => {
    toastErrorMock.mockReset();
    toastSuccessMock.mockReset();
    generateCodeMock.mockReset();
  });

  it("shows error toast and skips onGenerateCode when BusinessLogicBlock prompt is empty", async () => {
    const onGenerateCode = vi.fn();
    const onModeChange = vi.fn();

    render(
      <BusinessLogicBlock
        mode="code"
        onModeChange={onModeChange}
        prompt="   "
        onPromptChange={vi.fn()}
        code="return {};"
        onCodeChange={vi.fn()}
        onGenerateCode={onGenerateCode}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Generate Code/i }));

    expect(toastErrorMock).toHaveBeenCalledWith(
      "Please enter a prompt before generating code.",
    );
    expect(onGenerateCode).not.toHaveBeenCalled();
    expect(onModeChange).toHaveBeenCalledWith("natural_language");
  });

  it("runs onGenerateCode and switches to code mode when BusinessLogicBlock prompt is valid", async () => {
    const onGenerateCode = vi.fn().mockResolvedValue(undefined);
    const onModeChange = vi.fn();

    render(
      <BusinessLogicBlock
        mode="natural_language"
        onModeChange={onModeChange}
        prompt="Uppercase the email field"
        onPromptChange={vi.fn()}
        code=""
        onCodeChange={vi.fn()}
        onGenerateCode={onGenerateCode}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Generate Code/i }));

    await waitFor(() => {
      expect(onGenerateCode).toHaveBeenCalledTimes(1);
      expect(onModeChange).toHaveBeenCalledWith("code");
    });
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  it("shows error toast and skips AI call when AuthHooksSection hook prompt is empty", async () => {
    const updateData = vi.fn();

    render(
      <Accordion type="single" value="hooks">
        <AuthHooksSection
          nodeId="auth_1"
          allNodes={[]}
          edges={[]}
          data={{
            label: "Auth",
            hooks: [
              {
                hookType: "db",
                model: "user",
                operation: "create",
                phase: "after",
                enabled: true,
                mode: "naturalLanguage",
                prompt: "",
              },
            ],
          }}
          updateData={updateData}
        />
      </Accordion>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Generate Code/i }));

    expect(toastErrorMock).toHaveBeenCalledWith(
      "Please enter a prompt before generating code.",
    );
    expect(generateCodeMock).not.toHaveBeenCalled();
    expect(updateData).not.toHaveBeenCalled();
  });

  it("calls AI generator and switches AuthHooksSection hook to code mode when prompt is provided", async () => {
    generateCodeMock.mockResolvedValue({
      code: "async (user, ctx) => {\n  console.log(user.id);\n}",
      source: "engine",
      isFallback: false,
    });
    const updateData = vi.fn();

    render(
      <Accordion type="single" value="hooks">
        <AuthHooksSection
          nodeId="auth_1"
          allNodes={[]}
          edges={[]}
          data={{
            label: "Auth",
            hooks: [
              {
                hookType: "db",
                model: "user",
                operation: "create",
                phase: "after",
                enabled: true,
                mode: "naturalLanguage",
                prompt: "Log newly created user id",
              },
            ],
          }}
          updateData={updateData}
        />
      </Accordion>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Generate Code/i }));

    await waitFor(() => {
      expect(generateCodeMock).toHaveBeenCalledTimes(1);
      expect(updateData).toHaveBeenCalledWith({
        hooks: [
          expect.objectContaining({
            mode: "code",
            code: "async (user, ctx) => {\n  console.log(user.id);\n}",
          }),
        ],
      });
    });
    expect(toastErrorMock).not.toHaveBeenCalled();
  });
});
