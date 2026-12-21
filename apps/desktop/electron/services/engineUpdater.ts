import { app } from "electron";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { log } from "../logger";
import { getMainWindow } from "../window";

export interface EngineManifest {
  packageVersion: string;
  minDesktopVersion?: string;
  sha256: string;
  size: number;
  commit?: string;
  builtAt: string;
}

export interface EngineUpdateState {
  status: "idle" | "checking" | "downloading" | "ready" | "up-to-date" | "error";
  activeSha256?: string;
  activeCommit?: string;
  availableSha256?: string;
  availableCommit?: string;
  pendingReload?: boolean;
  source?: string;
  error?: string;
}

interface UpdateCandidateSource {
  name: string;
  manifestUrl: string;
  bundleUrl: string;
}

const DEFAULT_ENGINE_UPDATE_URL = "https://engine.dezign2app.com/desktop-engine";
const DEFAULT_GITHUB_ENGINE_RELEASE_URL =
  "https://github.com/subhash131/dezign2app/releases/download/engine-latest";
const MANIFEST_TIMEOUT_MS = 8_000;
const BUNDLE_TIMEOUT_MS = 60_000;

let lastEngineUpdateState: EngineUpdateState = { status: "idle" };
let inFlightCheck: Promise<EngineUpdateState> | null = null;
let lastCheckTimestamp = 0;

function parseSemverParts(raw?: string): [number, number, number] {
  if (!raw) return [0, 0, 0];
  const cleaned = raw.trim().replace(/^beta-v/i, "").replace(/^v/i, "");
  const core = cleaned.split("-")[0] || "0.0.0";
  const parts = core.split(".").map((n) => {
    const parsed = Number.parseInt(n, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemverParts(a);
  const pb = parseSemverParts(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) {
      return pa[i] > pb[i] ? 1 : -1;
    }
  }
  return 0;
}

export function isDesktopVersionCompatible(
  minDesktopVersion: string | undefined,
  currentDesktopVersion: string,
): boolean {
  if (!minDesktopVersion || !minDesktopVersion.trim()) return true;
  return compareSemver(currentDesktopVersion, minDesktopVersion) >= 0;
}

export function isValidEngineManifest(raw: unknown): raw is EngineManifest {
  if (!raw || typeof raw !== "object") return false;
  const candidate = raw as Record<string, unknown>;
  return (
    typeof candidate.sha256 === "string" &&
    /^[a-f0-9]{64}$/i.test(candidate.sha256) &&
    typeof candidate.size === "number" &&
    candidate.size > 0 &&
    typeof candidate.builtAt === "string" &&
    !Number.isNaN(Date.parse(candidate.builtAt))
  );
}

export function shouldUsePatchedManifest(
  patched: EngineManifest,
  bundled: EngineManifest | null,
  currentDesktopVersion: string,
): boolean {
  if (!isDesktopVersionCompatible(patched.minDesktopVersion, currentDesktopVersion)) {
    return false;
  }
  if (!bundled) return true;
  if (patched.sha256.toLowerCase() === bundled.sha256.toLowerCase()) {
    return false;
  }
  const patchedTime = Date.parse(patched.builtAt);
  const bundledTime = Date.parse(bundled.builtAt);
  if (Number.isFinite(patchedTime) && Number.isFinite(bundledTime)) {
    return patchedTime >= bundledTime;
  }
  return true;
}

export function computeFileSha256(filePath: string): string {
  const buffer = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function readJsonFile<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
  } catch {
    return null;
  }
}

function readEnvFileValues(envPath: string): Record<string, string> {
  const values: Record<string, string> = {};
  try {
    if (!fs.existsSync(envPath)) return values;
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
      values[key] = val;
    }
  } catch {
    // Non-fatal
  }
  return values;
}

function getBundledEngineDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "engine");
  }
  return path.resolve(__dirname, "../../../system-design-engine/dist");
}

function getEngineCacheRoot(): string {
  return path.join(app.getPath("userData"), "engine-cache");
}

function getBundledManifest(): EngineManifest | null {
  const dir = getBundledEngineDir();
  const manifestPath = app.isPackaged
    ? path.join(dir, "manifest.json")
    : path.join(dir, "desktop-manifest.json");
  const raw = readJsonFile<unknown>(manifestPath);
  return isValidEngineManifest(raw) ? raw : null;
}

export function resolveActiveEngineEntry(): {
  engineDir: string;
  entryPath: string;
  manifest: EngineManifest | null;
  isPatched: boolean;
} {
  const engineDir = getBundledEngineDir();
  const bundledEntry = app.isPackaged
    ? path.join(engineDir, "index.cjs")
    : path.join(engineDir, "desktop.cjs");
  const bundledManifest = getBundledManifest();

  if (!app.isPackaged || process.windowsStore) {
    return {
      engineDir,
      entryPath: bundledEntry,
      manifest: bundledManifest,
      isPatched: false,
    };
  }

  const cacheRoot = getEngineCacheRoot();
  const activeMetaPath = path.join(cacheRoot, "active.json");
  const activeManifest = readJsonFile<unknown>(activeMetaPath);

  if (
    isValidEngineManifest(activeManifest) &&
    shouldUsePatchedManifest(activeManifest, bundledManifest, app.getVersion())
  ) {
    const versionId = activeManifest.sha256.slice(0, 16).toLowerCase();
    const cachedEntry = path.join(cacheRoot, "versions", versionId, "index.cjs");
    if (fs.existsSync(cachedEntry)) {
      try {
        const actualSha = computeFileSha256(cachedEntry);
        if (actualSha.toLowerCase() === activeManifest.sha256.toLowerCase()) {
          return {
            engineDir,
            entryPath: cachedEntry,
            manifest: activeManifest,
            isPatched: true,
          };
        }
        console.warn("[engine-updater] Cached engine bundle failed SHA-256 check; falling back to bundled.");
      } catch (err) {
        console.warn("[engine-updater] Failed to verify cached engine bundle:", err);
      }
    }
  }

  return {
    engineDir,
    entryPath: bundledEntry,
    manifest: bundledManifest,
    isPatched: false,
  };
}

function getUpdateSources(): UpdateCandidateSource[] {
  const bundledEnv = readEnvFileValues(path.join(getBundledEngineDir(), ".env"));
  const rawServerBase = (
    process.env.ENGINE_UPDATE_URL ||
    bundledEnv.ENGINE_UPDATE_URL ||
    DEFAULT_ENGINE_UPDATE_URL
  )
    .trim()
    .replace(/\/+$/, "");

  const serverBase = rawServerBase
    ? rawServerBase.endsWith("/desktop-engine")
      ? rawServerBase
      : `${rawServerBase}/desktop-engine`
    : "";

  const githubBase = (
    process.env.ENGINE_GITHUB_RELEASE_URL ||
    bundledEnv.ENGINE_GITHUB_RELEASE_URL ||
    DEFAULT_GITHUB_ENGINE_RELEASE_URL
  )
    .trim()
    .replace(/\/+$/, "");

  const sources: UpdateCandidateSource[] = [];
  if (serverBase) {
    sources.push({
      name: "engine-server",
      manifestUrl: `${serverBase}/manifest.json`,
      bundleUrl: `${serverBase}/index.cjs`,
    });
  }
  if (githubBase) {
    sources.push({
      name: "github-release",
      manifestUrl: `${githubBase}/desktop-manifest.json`,
      bundleUrl: `${githubBase}/desktop.cjs`,
    });
  }
  return sources;
}

async function fetchJsonWithTimeout(url: string, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "Cache-Control": "no-cache" },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${url}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function downloadBufferWithTimeout(url: string, timeoutMs: number): Promise<Buffer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "Cache-Control": "no-cache" },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} downloading ${url}`);
    }
    const arrayBuffer = await res.arrayBuffer();
    return Buffer.from(arrayBuffer);
  } finally {
    clearTimeout(timer);
  }
}

function pruneOldCachedVersions(keepSha256List: Array<string | undefined | null>): void {
  try {
    const versionsDir = path.join(getEngineCacheRoot(), "versions");
    if (!fs.existsSync(versionsDir)) return;
    const keepIds = new Set(
      keepSha256List
        .filter((s): s is string => typeof s === "string" && s.length >= 16)
        .map((s) => s.slice(0, 16).toLowerCase()),
    );
    for (const entry of fs.readdirSync(versionsDir)) {
      if (!keepIds.has(entry.toLowerCase())) {
        fs.rmSync(path.join(versionsDir, entry), { recursive: true, force: true });
      }
    }
  } catch {
    // Best-effort cleanup
  }
}

function emitEngineUpdateState(next: EngineUpdateState): EngineUpdateState {
  lastEngineUpdateState = next;
  const mainWindow = getMainWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("engine:update-status", lastEngineUpdateState);
  }
  return lastEngineUpdateState;
}

export function getEngineUpdateState(): EngineUpdateState {
  return lastEngineUpdateState;
}

export function markEngineReloadApplied(activeSha256?: string | null, activeCommit?: string): void {
  if (lastEngineUpdateState.pendingReload) {
    emitEngineUpdateState({
      status: "up-to-date",
      activeSha256: activeSha256 ?? lastEngineUpdateState.availableSha256,
      activeCommit: activeCommit ?? lastEngineUpdateState.availableCommit,
      pendingReload: false,
      source: lastEngineUpdateState.source,
    });
  }
}

export function getLastEngineCheckTimestamp(): number {
  return lastCheckTimestamp;
}

export async function checkForEngineUpdates(options?: {
  isRunning?: boolean;
  runningSha256?: string | null;
}): Promise<EngineUpdateState> {
  if (!app.isPackaged || process.windowsStore) {
    return lastEngineUpdateState;
  }

  if (inFlightCheck) {
    return inFlightCheck;
  }

  inFlightCheck = (async () => {
    lastCheckTimestamp = Date.now();
    const active = resolveActiveEngineEntry();
    const bundled = getBundledManifest();

    emitEngineUpdateState({
      ...lastEngineUpdateState,
      status: "checking",
      activeSha256: active.manifest?.sha256,
      activeCommit: active.manifest?.commit,
      error: undefined,
    });

    const sources = getUpdateSources();
    let lastError: string | undefined;

    for (const source of sources) {
      try {
        const rawManifest = await fetchJsonWithTimeout(
          source.manifestUrl,
          MANIFEST_TIMEOUT_MS,
        );
        if (!isValidEngineManifest(rawManifest)) {
          throw new Error(`Invalid engine manifest from ${source.name}`);
        }

        if (!isDesktopVersionCompatible(rawManifest.minDesktopVersion, app.getVersion())) {
          log(
            `[engine-updater] Patch ${rawManifest.sha256.slice(0, 8)} requires desktop >= v${rawManifest.minDesktopVersion} (current v${app.getVersion()}); skipping sidecar patch.`,
          );
          return emitEngineUpdateState({
            status: "up-to-date",
            activeSha256: active.manifest?.sha256,
            activeCommit: active.manifest?.commit,
            pendingReload: false,
            source: source.name,
          });
        }

        if (
          bundled &&
          Date.parse(rawManifest.builtAt) < Date.parse(bundled.builtAt)
        ) {
          return emitEngineUpdateState({
            status: "up-to-date",
            activeSha256: active.manifest?.sha256,
            activeCommit: active.manifest?.commit,
            pendingReload: false,
            source: source.name,
          });
        }

        if (
          active.manifest &&
          active.manifest.sha256.toLowerCase() === rawManifest.sha256.toLowerCase()
        ) {
          const needsReload = Boolean(
            options?.isRunning &&
              options.runningSha256 &&
              options.runningSha256.toLowerCase() !== rawManifest.sha256.toLowerCase(),
          );
          return emitEngineUpdateState({
            status: needsReload ? "ready" : "up-to-date",
            activeSha256: active.manifest.sha256,
            activeCommit: active.manifest.commit,
            availableSha256: needsReload ? rawManifest.sha256 : undefined,
            availableCommit: needsReload ? rawManifest.commit : undefined,
            pendingReload: needsReload,
            source: source.name,
          });
        }

        log(
          `[engine-updater] Downloading local engine patch (${rawManifest.sha256.slice(0, 8)}) from ${source.name}...`,
        );
        emitEngineUpdateState({
          status: "downloading",
          activeSha256: active.manifest?.sha256,
          activeCommit: active.manifest?.commit,
          availableSha256: rawManifest.sha256,
          availableCommit: rawManifest.commit,
          pendingReload: lastEngineUpdateState.pendingReload,
          source: source.name,
        });

        const bundleBuffer = await downloadBufferWithTimeout(
          source.bundleUrl,
          BUNDLE_TIMEOUT_MS,
        );
        const downloadedSha = crypto
          .createHash("sha256")
          .update(bundleBuffer)
          .digest("hex");

        if (downloadedSha.toLowerCase() !== rawManifest.sha256.toLowerCase()) {
          throw new Error(
            `Checksum mismatch from ${source.name}: expected ${rawManifest.sha256}, got ${downloadedSha}`,
          );
        }

        const cacheRoot = getEngineCacheRoot();
        const versionId = rawManifest.sha256.slice(0, 16).toLowerCase();
        const versionDir = path.join(cacheRoot, "versions", versionId);
        fs.mkdirSync(versionDir, { recursive: true });

        const tmpEntry = path.join(versionDir, `index.cjs.tmp-${Date.now()}`);
        const finalEntry = path.join(versionDir, "index.cjs");
        fs.writeFileSync(tmpEntry, bundleBuffer);
        fs.renameSync(tmpEntry, finalEntry);

        fs.writeFileSync(
          path.join(versionDir, "manifest.json"),
          JSON.stringify(rawManifest, null, 2) + "\n",
          "utf8",
        );

        const tmpActive = path.join(cacheRoot, `active.json.tmp-${Date.now()}`);
        fs.writeFileSync(
          tmpActive,
          JSON.stringify(rawManifest, null, 2) + "\n",
          "utf8",
        );
        fs.renameSync(tmpActive, path.join(cacheRoot, "active.json"));

        pruneOldCachedVersions([rawManifest.sha256, options?.runningSha256]);

        const needsReload = Boolean(
          options?.isRunning &&
            options.runningSha256?.toLowerCase() !== rawManifest.sha256.toLowerCase(),
        );

        log(
          `[engine-updater] Staged local engine patch ${versionId}${needsReload ? " (pending sidecar reload)" : " (ready for next launch)"}`,
        );

        return emitEngineUpdateState({
          status: needsReload ? "ready" : "up-to-date",
          activeSha256: needsReload
            ? options?.runningSha256 ?? active.manifest?.sha256
            : rawManifest.sha256,
          activeCommit: needsReload ? active.manifest?.commit : rawManifest.commit,
          availableSha256: rawManifest.sha256,
          availableCommit: rawManifest.commit,
          pendingReload: needsReload,
          source: source.name,
        });
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        console.warn(`[engine-updater] Source ${source.name} failed: ${lastError}`);
      }
    }

    return emitEngineUpdateState({
      status: "error",
      activeSha256: active.manifest?.sha256,
      activeCommit: active.manifest?.commit,
      pendingReload: lastEngineUpdateState.pendingReload,
      error: lastError || "Unable to reach engine update sources",
    });
  })().finally(() => {
    inFlightCheck = null;
  });

  return inFlightCheck;
}
