import { describe, it, expect } from "vitest";
import {
  buildDefaultStudioBinding,
  canPlaceAt,
  findNextOpenSlot,
  resolveStackTierZIndex,
  sortBindingsForMobileReadingOrder,
} from "../gridEngine";

describe("Lego Grid Engine", () => {
  it("prevents accidental overlap when allowOverlap is false and allows it when true", () => {
    const first = buildDefaultStudioBinding({
      id: "b1",
      name: "Card1",
      componentType: "card",
      existingBindings: [],
      preferredPlacement: { colStart: 3, rowStart: 2, colSpan: 4, rowSpan: 3 },
    });

    const overlapping = { colStart: 5, colSpan: 3, rowStart: 3, rowSpan: 2 };
    expect(canPlaceAt([first], overlapping, undefined, 12, false)).toBe(false);
    expect(canPlaceAt([first], overlapping, undefined, 12, true)).toBe(true);
  });

  it("finds next non-overlapping Lego slot and preserves mobile reading order", () => {
    const a = buildDefaultStudioBinding({
      id: "a",
      name: "TopRight",
      componentType: "button",
      existingBindings: [],
      preferredPlacement: { colStart: 8, rowStart: 1, colSpan: 2, rowSpan: 1 },
    });
    const b = buildDefaultStudioBinding({
      id: "b",
      name: "TopLeft",
      componentType: "button",
      existingBindings: [a],
      preferredPlacement: { colStart: 1, rowStart: 1, colSpan: 2, rowSpan: 1 },
    });

    const nextSlot = findNextOpenSlot([a, b], 4, 2, 12, 1);
    expect(nextSlot.colStart).toBe(3);
    expect(nextSlot.rowStart).toBe(1);

    const sorted = sortBindingsForMobileReadingOrder([a, b]);
    expect(sorted.map((x) => x.id)).toEqual(["b", "a"]);
  });

  it("resolves semantic Z-tiers deterministically", () => {
    expect(resolveStackTierZIndex("flow")).toBe(0);
    expect(resolveStackTierZIndex("elevated", 4)).toBe(14);
    expect(resolveStackTierZIndex("sticky", 2)).toBe(32);
    expect(resolveStackTierZIndex("overlay")).toBe(50);
    expect(resolveStackTierZIndex("toast")).toBe(60);
  });
});
