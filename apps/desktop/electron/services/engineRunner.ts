import { app, utilityProcess, UtilityProcess } from "electron";
import fs from "node:fs";
import path from "node:path";
import { getAvailablePort } from "../constants";
import { log } from "../logger";

export interface LocalEngineStatus {
  running: boolean;
  url: string | null;
  port: number | null;
}

let engineProcess: UtilityProcess | null = null;
let enginePort: number | null = null;
let engineUrl: string | null = null;
let startupPromise: Promise<{ url: string; port: number }> | null = null;

const ENGINE_DEFAULT_PORT = 47500;
const HEALTH_TIMEOUT_MS = 15_000;
const HEALTH_POLL_INTERVAL_MS = 200;

function resolveEnginePaths(): { engineDir: string; entryPath: string } {
  if (app.isPackaged) {
    const engineDir = path.join(process.resourcesPath, "engine");
    return {
      engineDir,
      entryPath: path.join(engineDir, "index.cjs"),
    };
  }

  const engineDir = path.resolve(__dirname, "../../../system-design-engine");
  const distIndex = path.join(engineDir, "dist", "index.js");
  const distDesktop = path.join(engineDir, "dist", "desktop.cjs");
  return {
    engineDir,
    entryPath: fs.existsSync(distIndex) ? distIndex : distDesktop,
  };
}

function readEnvFileInto(envPath: string, target: Record<string, string | undefined>): void {
  if (!fs.existsSync(envPath)) return;
  try {
    const content = fs.readFileSync(envPath, "utf8");
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!target[key]) {
        target[key] = val;
      }
    }
  } catch {
    // Non-fatal; sidecar also reads .env from cwd via dotenv/config
  }
}

async function isEngineHealthy(url: string): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1000);
    const res = await fetch(`${url}/health`, { signal: controller.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForEngineReady(
  url: string,
  child: UtilityProcess,
  getStderr: () => string,
): Promise<void> {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  let exitedEarly: number | null = null;

  const onExit = (code: number) => {
    exitedEarly = code;
  };
  child.once("exit", onExit);

  try {
    while (Date.now() < deadline) {
      if (exitedEarly !== null) {
        const errTail = getStderr().trim().slice(-600);
        throw new Error(
          `Local system-design-engine exited early (code ${exitedEarly})${
            errTail ? `: ${errTail}` : ""
          }`,
        );
      }
      if (await isEngineHealthy(url)) {
        return;
      }
      await new Promise((r) => setTimeout(r, HEALTH_POLL_INTERVAL_MS));
    }

    const errTail = getStderr().trim().slice(-600);
    throw new Error(
      `Timed out waiting for local system-design-engine at ${url}${
        errTail ? `: ${errTail}` : ""
      }`,
    );
  } finally {
    child.removeListener("exit", onExit);
  }
}

export function getLocalEngineStatus(): LocalEngineStatus {
  const running = Boolean(engineProcess && engineUrl && enginePort !== null);
  return {
    running,
    url: running ? engineUrl : null,
    port: running ? enginePort : null,
  };
}

export async function ensureLocalEngineRunning(
  convexUrlHint?: string,
): Promise<{ url: string; port: number }> {
  if (engineProcess && engineUrl && enginePort !== null) {
    if (await isEngineHealthy(engineUrl)) {
      return { url: engineUrl, port: enginePort };
    }
    stopLocalEngine();
  }

  if (startupPromise) {
    return startupPromise;
  }

  startupPromise = (async () => {
    const { engineDir, entryPath } = resolveEnginePaths();
    if (!fs.existsSync(entryPath)) {
      throw new Error(
        `Local system-design-engine bundle not found at ${entryPath}. Run "pnpm --filter system-design-engine build" first.`,
      );
    }

    const port = await getAvailablePort(ENGINE_DEFAULT_PORT);
    const url = `http://127.0.0.1:${port}`;

    const env: Record<string, string | undefined> = {
      ...process.env,
      NODE_ENV: app.isPackaged ? "production" : process.env.NODE_ENV || "development",
      HOST: "127.0.0.1",
      PORT: String(port),
    };

    // Strip server-side platform LLM keys so the desktop sidecar only uses explicit user-configured models
    delete env.LLM_API_KEY;
    delete env.OPENAI_API_KEY;
    delete env.GROQ_API_KEY;

    readEnvFileInto(path.join(engineDir, ".env"), env);
    if (!env.CONVEX_URL && convexUrlHint?.trim()) {
      env.CONVEX_URL = convexUrlHint.trim();
    }
    if (env.CONVEX_URL && !env.CONVEX_SITE_URL) {
      env.CONVEX_SITE_URL = env.CONVEX_URL.replace(".convex.cloud", ".convex.site");
    }

    log(`[engine-runner] Starting local system-design-engine on ${url} (${entryPath})`);

    let stderrBuffer = "";
    const child = utilityProcess.fork(entryPath, [], {
      cwd: engineDir,
      env: env as NodeJS.ProcessEnv,
      serviceName: "system-design-engine",
      stdio: "pipe",
    });

    child.stdout?.on("data", (data: Buffer) => {
      log("[local-engine]", data.toString().trimEnd());
    });
    child.stderr?.on("data", (data: Buffer) => {
      const msg = data.toString();
      stderrBuffer += msg;
      console.error("[local-engine:err]", msg.trimEnd());
    });
    child.on("exit", (code) => {
      log(`[engine-runner] Local system-design-engine exited with code ${code}`);
      if (engineProcess === child) {
        engineProcess = null;
        enginePort = null;
        engineUrl = null;
      }
    });

    engineProcess = child;
    enginePort = port;
    engineUrl = url;

    try {
      await waitForEngineReady(url, child, () => stderrBuffer);
      log(`[engine-runner] Local system-design-engine ready at ${url}`);
      return { url, port };
    } catch (err) {
      stopLocalEngine();
      throw err;
    }
  })().finally(() => {
    startupPromise = null;
  });

  return startupPromise;
}

export function stopLocalEngine(): void {
  if (engineProcess) {
    try {
      engineProcess.kill();
    } catch (err) {
      console.warn("[engine-runner] Failed to kill local engine process:", err);
    }
    engineProcess = null;
  }
  enginePort = null;
  engineUrl = null;
}
