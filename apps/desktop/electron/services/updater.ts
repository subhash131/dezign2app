import { app, dialog } from "electron";
import { autoUpdater } from "electron-updater";
import { getMainWindow } from "../window";
import { log } from "../logger";
import { checkLocalEngineUpdateNow } from "./engineRunner";

let isInitialized = false;

export interface UpdaterState {
  status:
    | "idle"
    | "checking"
    | "available"
    | "downloading"
    | "downloaded"
    | "not-available"
    | "error";
  version?: string;
  percent?: number;
  error?: string;
}

let lastUpdaterState: UpdaterState = { status: "idle" };

/**
 * Returns the latest recorded auto-updater state.
 */
export function getUpdaterState(): UpdaterState {
  return lastUpdaterState;
}

/**
 * Allows manual or test simulation of updater status (useful in local dev).
 */
export function simulateUpdaterStatus(mock: Partial<UpdaterState>): void {
  sendUpdaterStatus(mock.status || "downloading", mock);
}

/**
 * Initializes the background auto-updater service.
 * Connects to GitHub Releases (via electron-builder configuration in package.json).
 */
export function initAutoUpdater(): void {
  // Never check for updates in unpacked local dev mode or Microsoft Store builds (Store handles updates)
  if (!app.isPackaged || process.windowsStore || isInitialized) {
    return;
  }

  isInitialized = true;

  // Automatically download updates in the background when available
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  // Log updater activities
  autoUpdater.on("checking-for-update", () => {
    log("[updater] Checking for updates on GitHub Releases...");
    sendUpdaterStatus("checking");
  });

  autoUpdater.on("update-available", (info) => {
    log(`[updater] Update found: v${info.version} (current: v${app.getVersion()})`);
    sendUpdaterStatus("available", { version: info.version });
  });

  autoUpdater.on("update-not-available", () => {
    log("[updater] App is up to date.");
    sendUpdaterStatus("not-available");
  });

  autoUpdater.on("error", (err) => {
    // Non-blocking log so an update server check failure never disrupts the user
    console.warn("[updater] Update check error (non-fatal):", err?.message || err);
    sendUpdaterStatus("error", { error: err?.message || String(err) });
  });

  autoUpdater.on("download-progress", (progress) => {
    const percent = Math.round(progress.percent);
    log(`[updater] Downloading update: ${percent}%`);
    sendUpdaterStatus("downloading", { percent, version: lastUpdaterState.version });
  });

  autoUpdater.on("update-downloaded", async (info) => {
    log(`[updater] Update v${info.version} downloaded successfully!`);
    sendUpdaterStatus("downloaded", { version: info.version, percent: 100 });
  });

  // Check for lightweight local engine sidecar patches shortly after startup
  setTimeout(() => {
    checkLocalEngineUpdateNow().catch((e) => {
      console.warn("[engine-updater] Initial check failed:", e?.message);
    });
  }, 4000);

  // Periodically check for local engine patches every 30 minutes
  setInterval(() => {
    checkLocalEngineUpdateNow().catch((e) => {
      console.warn("[engine-updater] Periodic check failed:", e?.message);
    });
  }, 30 * 60 * 1000);

  // Initial check after a short 10-second startup delay to keep app launch instant
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((e) => {
      console.warn("[updater] Initial check failed:", e?.message);
    });
  }, 10000);

  // Periodically check for updates every 4 hours
  setInterval(() => {
    autoUpdater.checkForUpdates().catch((e) => {
      console.warn("[updater] Periodic check failed:", e?.message);
    });
  }, 4 * 60 * 60 * 1000);
}

/**
 * Manually checks for updates (can be triggered via IPC / settings menu).
 */
export async function checkForUpdatesManual(): Promise<{ success: boolean; message?: string }> {
  if (!app.isPackaged) {
    return { success: false, message: "Updates cannot be checked in development mode." };
  }
  if (process.windowsStore) {
    return { success: false, message: "Updates are managed by the Microsoft Store." };
  }

  try {
    const [result] = await Promise.all([
      autoUpdater.checkForUpdates(),
      checkLocalEngineUpdateNow().catch(() => null),
    ]);
    return { success: true, message: result?.updateInfo?.version };
  } catch (err: unknown) {
    return { success: false, message: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Restarts the app and installs the downloaded update.
 */
export function quitAndInstall(): void {
  autoUpdater.quitAndInstall();
}

/**
 * Sends update status events to the renderer window if active.
 */
export function sendUpdaterStatus(
  status: UpdaterState["status"],
  payload?: Partial<UpdaterState>
): void {
  lastUpdaterState = {
    status,
    version: payload?.version ?? lastUpdaterState.version,
    percent:
      payload?.percent !== undefined
        ? payload.percent
        : status === "downloaded"
          ? 100
          : lastUpdaterState.percent,
    error: payload?.error,
  };

  const mainWindow = getMainWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("updater:status", lastUpdaterState);
  }
}
