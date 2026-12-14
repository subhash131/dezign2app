const { spawn, execSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const electron = require("electron");

const engineBundle = path.join(__dirname, "../../system-design-engine/dist/desktop.cjs");
if (!fs.existsSync(engineBundle)) {
  console.log("[desktop:dev] Building system-design-engine desktop bundle for local sidecar...");
  execSync("pnpm --filter system-design-engine run build:desktop", {
    stdio: "inherit",
    cwd: path.join(__dirname, "../../.."),
  });
}

// Ensure ELECTRON_RUN_AS_NODE is stripped so Electron runs as Electron, not pure Node.js
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electron, ["."], {
  stdio: "inherit",
  env,
});

child.on("close", (code) => {
  process.exit(code ?? 0);
});

child.on("error", (err) => {
  console.error("Failed to launch Electron:", err);
  process.exit(1);
});

