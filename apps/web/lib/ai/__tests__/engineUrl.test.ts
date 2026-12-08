import { describe, expect, it } from "vitest";
import { normalizeSystemDesignEngineUrl } from "../engineUrl";

describe("normalizeSystemDesignEngineUrl", () => {
  it("prepends https:// when protocol is missing for remote hosts", () => {
    expect(
      normalizeSystemDesignEngineUrl("dezign2app-production.up.railway.app/"),
    ).toBe("https://dezign2app-production.up.railway.app");
  });

  it("prepends http:// for localhost/127.0.0.1 when protocol is missing", () => {
    expect(normalizeSystemDesignEngineUrl("localhost:3002/")).toBe(
      "http://localhost:3002",
    );
    expect(normalizeSystemDesignEngineUrl("127.0.0.1:47500")).toBe(
      "http://127.0.0.1:47500",
    );
  });

  it("preserves explicit http:// or https:// protocols", () => {
    expect(
      normalizeSystemDesignEngineUrl("https://dezign2app-production.up.railway.app/"),
    ).toBe("https://dezign2app-production.up.railway.app");
    expect(normalizeSystemDesignEngineUrl("http://localhost:3002")).toBe(
      "http://localhost:3002",
    );
  });
});
