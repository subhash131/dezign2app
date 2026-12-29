import { describe, it, expect, vi, beforeAll } from "vitest";
import React from "react";
import { render, act } from "@testing-library/react";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@workspace/ui/components/select";

beforeAll(() => {
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = vi.fn();
  }
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = vi.fn(() => false);
  }
  if (!global.ResizeObserver) {
    global.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

describe("Radix Select in React 19", () => {
  it("checks open={true} and parent rerenders", async () => {
    const spy = vi.spyOn(console, "error");
    let renders = 0;

    function Wrapper({ open, tick }: { open?: boolean; tick: number }) {
      renders++;
      return (
        <div data-tick={tick}>
          <Select value="better_auth" open={open}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="better_auth">Better Auth</SelectItem>
            </SelectContent>
          </Select>
        </div>
      );
    }

    const { rerender } = render(
      <React.StrictMode>
        <Wrapper tick={0} />
      </React.StrictMode>,
    );

    await act(async () => {
      rerender(
        <React.StrictMode>
          <Wrapper tick={1} open={true} />
        </React.StrictMode>,
      );
      await new Promise((r) => setTimeout(r, 100));
    });

    const errors = spy.mock.calls.map((c) => c.map(String).join(" "));
    spy.mockRestore();
    console.log("RENDERS:", renders, "ERRORS:", errors);
    expect(errors.filter((e) => e.includes("Maximum update depth"))).toEqual([]);
  });
});
