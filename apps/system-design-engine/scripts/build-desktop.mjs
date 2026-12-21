import crypto from "node:crypto";
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const engineRoot = path.resolve(__dirname, "..");
const distDir = path.join(engineRoot, "dist");
const outfile = path.join(distDir, "desktop.cjs");
const manifestFile = path.join(distDir, "desktop-manifest.json");

function resolveGitCommit() {
  const fromEnv = process.env.GITHUB_SHA || process.env.RAILWAY_GIT_COMMIT_SHA;
  if (fromEnv && fromEnv.trim()) {
    return fromEnv.trim().slice(0, 12);
  }
  try {
    return execSync("git rev-parse --short=12 HEAD", {
      cwd: engineRoot,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return undefined;
  }
}

async function main() {
  fs.mkdirSync(distDir, { recursive: true });

  await esbuild.build({
    entryPoints: [path.join(engineRoot, "src/index.ts")],
    bundle: true,
    platform: "node",
    target: "node20",
    format: "cjs",
    outfile,
  });

  const pkg = JSON.parse(
    fs.readFileSync(path.join(engineRoot, "package.json"), "utf8"),
  );
  const bundleBuffer = fs.readFileSync(outfile);
  const sha256 = crypto.createHash("sha256").update(bundleBuffer).digest("hex");
  const commit = resolveGitCommit();

  const manifest = {
    packageVersion: typeof pkg.version === "string" ? pkg.version : "0.0.1",
    minDesktopVersion:
      process.env.ENGINE_MIN_DESKTOP_VERSION ||
      (typeof pkg.minDesktopVersion === "string" ? pkg.minDesktopVersion : "0.0.0"),
    sha256,
    size: bundleBuffer.byteLength,
    ...(commit ? { commit } : {}),
    builtAt: new Date().toISOString(),
  };

  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  console.log(
    `[build:desktop] Built ${outfile} (${(bundleBuffer.byteLength / (1024 * 1024)).toFixed(2)} MB, sha256: ${sha256.slice(0, 12)})`,
  );
}

main().catch((err) => {
  console.error("[build:desktop] Failed:", err);
  process.exit(1);
});
