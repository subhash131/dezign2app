import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import React from "react";
import { render, act, screen, fireEvent } from "@testing-library/react";
import { ResendConnectionCard } from "../ResendConnectionCard";

vi.mock("sonner", () => ({
  toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

vi.mock("@/lib/services/resendService", () => ({
  testResendConnection: vi.fn().mockResolvedValue({ success: true, domainsCount: 1 }),
  importResendDomains: vi.fn().mockResolvedValue({ success: true, domains: [] }),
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

describe("ResendConnectionCard", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("shows Missing Key badge and alert when RESEND_API_KEY is unconfigured, and clears it after saving", async () => {
    render(
      <ResendConnectionCard
        projectId="proj-1"
        apiKeyEnv="RESEND_API_KEY"
        webhookSecretEnv="RESEND_WEBHOOK_SECRET"
        fromEmailEnv="EMAIL_FROM"
        receivingDomainEnv="RESEND_RECEIVING_DOMAIN"
      />,
    );

    expect(screen.getByText("Missing Key")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("RESEND_API_KEY is empty");

    const apiKeyInput = screen.getByPlaceholderText("re_...");
    fireEvent.change(apiKeyInput, { target: { value: "re_unsaved_123" } });
    expect(screen.getByRole("alert").textContent).toContain("not saved to .env yet");

    const saveButtons = screen.getAllByRole("button", { name: "Save" });
    await act(async () => {
      fireEvent.click(saveButtons[0]!);
    });

    expect(screen.queryByText("Missing Key")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
