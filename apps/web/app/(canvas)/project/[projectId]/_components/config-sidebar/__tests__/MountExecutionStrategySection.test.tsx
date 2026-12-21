import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MountExecutionStrategySection } from "../web-page-event-config/MountExecutionStrategySection";
import type { MountConfig } from "@workspace/canvas/types";

describe("MountExecutionStrategySection", () => {
  it("renders with default client strategy selected", () => {
    const config: MountConfig = { strategy: "client" };
    const onChange = vi.fn();

    render(
      <MountExecutionStrategySection
        mountConfig={config}
        onChange={onChange}
      />
    );

    expect(screen.getByText("Client (useEffect)")).toBeDefined();
    expect(screen.getByText("Server-Side (SSR)")).toBeDefined();
    expect(screen.getByText(/Runs in the user's browser after mount/i)).toBeDefined();
    expect(screen.getByText(/Client Component/i)).toBeDefined();
  });

  it("switches to SSR when Server-Side card is clicked", () => {
    const config: MountConfig = { strategy: "client" };
    const onChange = vi.fn();

    render(
      <MountExecutionStrategySection
        mountConfig={config}
        onChange={onChange}
      />
    );

    const ssrCard = screen.getByText("Server-Side (SSR)");
    fireEvent.click(ssrCard);

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        strategy: "ssr",
        cacheMode: "no-store",
      })
    );
  });

  it("shows cache mode options and warning when SSR is selected on a protected page", () => {
    const config: MountConfig = { strategy: "ssr", cacheMode: "no-store" };
    const onChange = vi.fn();

    render(
      <MountExecutionStrategySection
        mountConfig={config}
        onChange={onChange}
        isProtected={true}
      />
    );

    expect(screen.getByText(/Notice:/i)).toBeDefined();
    expect(screen.getByText("Next.js Cache Strategy")).toBeDefined();
    expect(screen.getByText("Dynamic (no-store)")).toBeDefined();
    expect(screen.getByText("Static (force-cache)")).toBeDefined();
    expect(screen.getByText("ISR (revalidate)")).toBeDefined();
    expect(screen.getByText(/Server Component/i)).toBeDefined();
  });

  it("updates cacheMode when an option is clicked", () => {
    const config: MountConfig = { strategy: "ssr", cacheMode: "no-store" };
    const onChange = vi.fn();

    render(
      <MountExecutionStrategySection
        mountConfig={config}
        onChange={onChange}
      />
    );

    const isrButton = screen.getByText("ISR (revalidate)");
    fireEvent.click(isrButton);

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        cacheMode: "revalidate",
      })
    );
  });

  it("renders revalidate input when revalidate cache mode is active", () => {
    const config: MountConfig = {
      strategy: "ssr",
      cacheMode: "revalidate",
      revalidateSeconds: 120,
    };
    const onChange = vi.fn();

    render(
      <MountExecutionStrategySection
        mountConfig={config}
        onChange={onChange}
      />
    );

    const input = screen.getByDisplayValue("120");
    expect(input).toBeDefined();

    fireEvent.change(input, { target: { value: "300" } });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        revalidateSeconds: 300,
      })
    );
  });

  it("disables SSR and shows reason when ssrDisabledReason is provided", () => {
    const config: MountConfig = { strategy: "client" };
    const onChange = vi.fn();

    render(
      <MountExecutionStrategySection
        mountConfig={config}
        onChange={onChange}
        ssrDisabledReason="Requires browser execution because pipeline uses Browser Storage (accesses browser localStorage or sessionStorage)."
      />
    );

    const ssrButton = screen.getByText("Server-Side (SSR)").closest('[role="button"]');
    expect(ssrButton).not.toBeNull();
    expect(ssrButton?.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText("Disabled")).toBeDefined();

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Server-Side (SSR) is disabled");
    expect(alert.textContent).toContain("Browser Storage");

    fireEvent.click(ssrButton!);
    fireEvent.keyDown(ssrButton!, { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("shows auto-switched notice and keeps Client active when wasAutoSwitchedToClient is true", () => {
    const config: MountConfig = { strategy: "ssr", cacheMode: "no-store" };
    const onChange = vi.fn();

    render(
      <MountExecutionStrategySection
        mountConfig={config}
        onChange={onChange}
        ssrDisabledReason="Requires browser execution because pipeline uses Mutate State (mutates React state or Zustand stores in the browser)."
        wasAutoSwitchedToClient={true}
      />
    );

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Auto-switched to Client (useEffect) — SSR disabled");
    expect(alert.textContent).toContain("Mutate State");
    expect(screen.queryByText("Next.js Cache Strategy")).toBeNull();
  });
});
