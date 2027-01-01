import { describe, it, expect } from "vitest";
import { runTransformerCode } from "../transformer-config/TransformerTestingSection";

describe("TransformerTestingSection runTransformerCode", () => {
  it("executes TypeScript transformer bodies with typed const declarations (no Missing initializer error)", async () => {
    const code = `
      const normalized: string = rawName.trim().toLowerCase();
      const { prefix }: { prefix: string } = { prefix: "usr" };
      const tags: Array<string> = [prefix, normalized];
      return {
        slug: tags.join("_") as string,
      };
    `;

    const res = await runTransformerCode(
      "normalizeUser",
      code,
      false,
      { rawName: "  Alice  " },
      {},
    );

    expect(res.error).toBeUndefined();
    expect(res.output).toEqual({ slug: "usr_alice" });
  });

  it("executes full exported TypeScript function declarations", async () => {
    const code = `
      export interface PriceInput { price: number; taxRate: number; }
      export interface PriceOutput { total: number; }
      export async function calcTotal({ price, taxRate }: PriceInput): Promise<PriceOutput> {
        const total: number = Number((price * (1 + taxRate)).toFixed(2));
        return { total };
      }
    `;

    const res = await runTransformerCode(
      "calcTotal",
      code,
      true,
      { price: 100, taxRate: 0.15 },
      {},
    );

    expect(res.error).toBeUndefined();
    expect(res.output).toEqual({ total: 115 });
  });

  it("ignores blank or invalid input field names and injects valid package bindings", async () => {
    const code = `
      const id: string = makeId(name);
      return { id, name };
    `;

    const res = await runTransformerCode(
      "buildUser",
      code,
      false,
      {
        "": "ignored",
        "invalid-name": "ignored",
        class: "ignored",
        name: "Bob",
      },
      {
        makeId: (n: string) => `id_${n.toLowerCase()}`,
        "bad as alias": "ignored",
      },
    );

    expect(res.error).toBeUndefined();
    expect(res.output).toEqual({ id: "id_bob", name: "Bob" });
  });

  it("returns runtime errors cleanly without throwing", async () => {
    const res = await runTransformerCode(
      "failFn",
      'const msg: string = "boom"; throw new Error(msg);',
      false,
      {},
      {},
    );

    expect(res.output).toBeUndefined();
    expect(res.error).toBe("boom");
  });
});
