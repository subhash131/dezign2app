import { describe, it, expect } from "vitest";
import { transpileTypeScriptForBrowser } from "../transpileTypeScriptBrowser";

describe("transpileTypeScriptForBrowser", () => {
  it("strips type annotations from const/let/var including generics, unions, and destructuring", () => {
    const src = [
      'const greeting: string = "hello";',
      "const counts: Record<string, Array<{ id: number; ok: boolean }>> = {};",
      "const { a, b }: { a: string; b: number } = payload;",
      "const [first, second]: [string, number] = pair;",
      "let maybe: string | null = null;",
      "let deferred!: number;",
      "const fn: (x: string, y?: number) => Promise<boolean> = async (x) => x.length > 0;",
    ].join("\n");

    const { jsCode, topLevelFunction } = transpileTypeScriptForBrowser(src);
    expect(topLevelFunction).toBeUndefined();
    expect(() => new Function("payload", "pair", jsCode)).not.toThrow();
  });

  it("strips interface, type aliases, import statements, and export keywords", () => {
    const src = [
      'import type { Foo } from "bar";',
      'import { v4 } from "uuid";',
      "export interface NestedConfig {",
      "  id: string;",
      "  meta: { tags: string[]; count: number };",
      "}",
      "export type Status = 'active' | 'paused' | { custom: string };",
      "const cfg: NestedConfig = { id: '1', meta: { tags: ['a'], count: 1 } };",
      "return { cfg };",
    ].join("\n");

    const { jsCode } = transpileTypeScriptForBrowser(src);
    expect(() => new Function(jsCode)).not.toThrow();
    const result = new Function(jsCode)();
    expect(result).toEqual({ cfg: { id: "1", meta: { tags: ["a"], count: 1 } } });
  });

  it("strips as, satisfies, and non-null assertions without breaking != or !flag", () => {
    const src = [
      "const str = (raw as string | null) ?? '';",
      "const obj = ({ a: 1, b: str } as const) satisfies { a: number; b: string };",
      "const upper = maybeStr!.toUpperCase();",
      "const flagOk = a !== b && !disabled;",
      "return { str, obj, upper, flagOk };",
    ].join("\n");

    const { jsCode } = transpileTypeScriptForBrowser(src);
    const fn = new Function("raw", "maybeStr", "a", "b", "disabled", jsCode);
    expect(fn("ok", "hi", 1, 2, false)).toEqual({
      str: "ok",
      obj: { a: 1, b: "ok" },
      upper: "HI",
      flagOk: true,
    });
  });

  it("strips parameter and return types on helper functions and arrow callbacks", () => {
    const src = [
      "function helper<T extends { name: string }>(item: T, prefix: string = 'pre'): string {",
      "  return `${prefix}:${item.name}`;",
      "}",
      "const mapped = items.map((x: { name: string }, idx?: number): string => `${idx}:${helper(x)}`);",
      "return { mapped };",
    ].join("\n");

    const { jsCode } = transpileTypeScriptForBrowser(src);
    const fn = new Function("items", jsCode);
    expect(fn([{ name: "alpha" }])).toEqual({ mapped: ["0:pre:alpha"] });
  });

  it("preserves strings, template literals, comments, regexes, ternaries, and object keys", () => {
    const src = [
      'const obj = { type: "admin", as: "alias", interface: "v1", label: "const x: string = 1;" };',
      "const re = /const\\s+x:\\s*string/g;",
      "const ratio = a < b && c > d ? a : b;",
      "const msg: string = `val=${(raw as string).trim()}`;",
      "// const broken: string = ;",
      "return { obj, matched: re.test('const x: string'), ratio, msg };",
    ].join("\n");

    const { jsCode } = transpileTypeScriptForBrowser(src);
    const fn = new Function("a", "b", "c", "d", "raw", jsCode);
    expect(fn(1, 2, 4, 3, "  hi  ")).toEqual({
      obj: { type: "admin", as: "alias", interface: "v1", label: "const x: string = 1;" },
      matched: true,
      ratio: 1,
      msg: "val=hi",
    });
  });

  it("detects top-level export async function declarations when no top-level return exists", () => {
    const src = [
      "export interface SlugInput { title: string; }",
      "export interface SlugOutput { slug: string; }",
      "export async function slugifyTitle({ title }: SlugInput): Promise<SlugOutput> {",
      "  const clean: string = title.trim().toLowerCase().replace(/\\s+/g, '-');",
      "  return { slug: clean };",
      "}",
    ].join("\n");

    const { jsCode, topLevelFunction } = transpileTypeScriptForBrowser(src, "slugifyTitle");
    expect(topLevelFunction).toEqual({
      name: "slugifyTitle",
      isDestructured: true,
      paramNames: [],
    });
    expect(() => new Function(jsCode)).not.toThrow();
  });
});
