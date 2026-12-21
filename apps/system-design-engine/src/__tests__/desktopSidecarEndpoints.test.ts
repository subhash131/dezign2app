import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../app";

describe("desktop sidecar update endpoints", () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        if (addr && typeof addr === "object") {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("serves desktop-manifest.json and desktop.cjs unauthenticated when built", async () => {
    const manifestPath = path.resolve(process.cwd(), "dist", "desktop-manifest.json");
    const bundlePath = path.resolve(process.cwd(), "dist", "desktop.cjs");

    const manifestRes = await fetch(`${baseUrl}/desktop-engine/manifest.json`);
    if (!fs.existsSync(manifestPath)) {
      expect(manifestRes.status).toBe(404);
      return;
    }

    expect(manifestRes.status).toBe(200);
    expect(manifestRes.headers.get("cache-control")).toBe("no-store");
    const manifest = (await manifestRes.json()) as {
      sha256: string;
      size: number;
      builtAt: string;
      packageVersion: string;
    };
    expect(manifest.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(manifest.size).toBeGreaterThan(0);
    expect(Number.isNaN(Date.parse(manifest.builtAt))).toBe(false);

    const bundleRes = await fetch(`${baseUrl}/desktop-engine/index.cjs`);
    expect(bundleRes.status).toBe(200);
    expect(bundleRes.headers.get("cache-control")).toBe("no-store");
    const bytes = Buffer.from(await bundleRes.arrayBuffer());
    const sha = crypto.createHash("sha256").update(bytes).digest("hex");
    expect(sha).toBe(manifest.sha256);
    expect(bytes.byteLength).toBe(fs.statSync(bundlePath).size);
  });
});
