import { BrowserWindow, dialog, screen, shell } from "electron";
import path from "path";
import {
  APP_NAME,
  DEV_SERVER_URL,
  PROD_SERVER_URL,
  IS_DEV,
  DEFAULT_PORT,
  getAppIcon,
} from "./constants";
import { log } from "./logger";
import { getStoredSessionToken, restoreSessionCookies } from "./services/auth";
import {
  buildConnectionFailedHtml,
  buildDevServerNotFoundHtml,
  buildSplashHtml,
} from "./splash";

let mainWindow: BrowserWindow | null = null;
let currentServerPort: number = DEFAULT_PORT;
let currentAppUrl: string = `http://127.0.0.1:${DEFAULT_PORT}`;

export function getMainWindow(): BrowserWindow | null {
  return mainWindow;
}

export function getCurrentServerPort(): number {
  return currentServerPort;
}

export function getCurrentAppUrl(): string {
  return currentAppUrl;
}

/**
 * Probes ports sequentially starting from startPort to find a responsive Next.js dev server.
 */
export async function detectDevServerUrl(
  startPort: number = DEFAULT_PORT,
  maxAttempts: number = 20
): Promise<string | null> {
  if (process.env.ELECTRON_DEV_URL) {
    return process.env.ELECTRON_DEV_URL.replace("localhost", "127.0.0.1");
  }

  for (let port = startPort; port < startPort + maxAttempts; port++) {
    for (const host of ["127.0.0.1", "localhost"]) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 400);
        const res = await fetch(`http://${host}:${port}/robots.txt`, {
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (res.status >= 200 && res.status < 500) {
          log(`[window] Detected active Next.js dev server on port ${port} (${host})`);
          return `http://127.0.0.1:${port}`;
        }
      } catch {
        // Port not active, check next host/port
      }
    }
  }
  return null;
}

export async function createMainWindow(): Promise<BrowserWindow> {
  const iconPath = getAppIcon();

  const primaryDisplay = screen.getPrimaryDisplay();
  const { width: screenWidth, height: screenHeight } = primaryDisplay.workAreaSize;

  // Initial window: large, spacious desktop presentation
  const initialWidth = Math.min(1440, Math.round(screenWidth * 0.85));
  const initialHeight = Math.min(900, Math.round(screenHeight * 0.85));

  // Minimum dimensions: allows 50% split-screen snapping, bounded at 50% of work area
  const minSplitWidth = Math.floor(screenWidth * 0.5);
  const minSplitHeight = Math.min(500, Math.floor(screenHeight * 0.5));

  mainWindow = new BrowserWindow({
    title: APP_NAME,
    width: initialWidth,
    height: initialHeight,
    minWidth: minSplitWidth,
    minHeight: minSplitHeight,
    center: true,
    autoHideMenuBar: true,
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    backgroundColor: "#09090b",
    show: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
    ...(iconPath ? { icon: iconPath } : {}),
  });

  // Inject x-electron-app header and ensure stored session cookies are attached on all requests
  mainWindow.webContents.session.webRequest.onBeforeSendHeaders(
    (details, callback) => {
      details.requestHeaders["x-electron-app"] = "1";
      const token = getStoredSessionToken();
      if (token) {
        const existingCookie =
          details.requestHeaders["Cookie"] ||
          details.requestHeaders["cookie"] ||
          "";
        if (!existingCookie.includes("better-auth.session_token=")) {
          const cookieAddition = `better-auth.session_token=${token}; is_electron=1`;
          details.requestHeaders["Cookie"] = existingCookie
            ? `${existingCookie}; ${cookieAddition}`
            : cookieAddition;
        }
      }
      callback({ cancel: false, requestHeaders: details.requestHeaders });
    }
  );

  // Forward renderer console logs to main process stdout
  mainWindow.webContents.on("console-message", (_event, level, message, line, sourceId) => {
    const levelNames = ["VERBOSE", "INFO", "WARN", "ERROR"];
    log(`[renderer:${levelNames[level] || level}] ${message} (${sourceId}:${line})`);
  });

  // Handle load failures gracefully (e.g. while dev server or Turbopack is compiling)
  mainWindow.webContents.on(
    "did-fail-load",
    (_event, errorCode, errorDescription, validatedURL) => {
      // Ignore aborted loads (such as fast redirects)
      if (errorCode === -3) return; // ERR_ABORTED
      console.warn(
        `[window] Page load warning on ${validatedURL}: ${errorDescription} (${errorCode})`
      );
      if (IS_DEV && mainWindow && !mainWindow.isDestroyed()) {
        setTimeout(() => {
          const devUrl = currentAppUrl || DEV_SERVER_URL.replace("localhost", "127.0.0.1");
          mainWindow
            ?.loadURL(`${devUrl}/projects`)
            .catch(() => {});
        }, 1500);
      }
    }
  );

  const showSplashScreen = (initialStatus: string = "Starting Dezign2App...") => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow
      .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(buildSplashHtml(initialStatus))}`)
      .catch(() => {});
  };

  const updateStatus = (text: string) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents
        .executeJavaScript(
          `if (window.setStatus) window.setStatus(${JSON.stringify(text)});`
        )
        .catch(() => {});
    }
  };

  const loadWithRetry = async (
    targetUrl: string,
    maxRetries: number = 20,
    delayMs: number = 1000
  ): Promise<void> => {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      try {
        log(`[window] Loading ${targetUrl} (attempt ${attempt}/${maxRetries})...`);
        if (attempt > 1) {
          updateStatus(`Connecting to workspace engine (attempt ${attempt}/${maxRetries})...`);
        }
        await mainWindow.loadURL(targetUrl);
        return;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(
          `[window] Attempt ${attempt}/${maxRetries} failed to load ${targetUrl}:`,
          message
        );
        if (attempt === maxRetries) {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow
              .loadURL(
                `data:text/html;charset=utf-8,${encodeURIComponent(buildConnectionFailedHtml(targetUrl))}`
              )
              .catch(() => {});
          }
          return;
        }
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  };

  const loadDevServerWithDiscovery = async (
    maxRetries: number = 30,
    delayMs: number = 1000
  ): Promise<void> => {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      if (!mainWindow || mainWindow.isDestroyed()) return;

      if (attempt > 1) {
        updateStatus(`Connecting to development server (attempt ${attempt}/${maxRetries})...`);
      }

      const discoveredUrl = await detectDevServerUrl(DEFAULT_PORT, 20);
      if (discoveredUrl) {
        currentAppUrl = discoveredUrl;
        const portMatch = discoveredUrl.match(/:(\d+)/);
        if (portMatch?.[1]) currentServerPort = parseInt(portMatch[1], 10);

        try {
          await restoreSessionCookies(discoveredUrl);
          log(`[window] Connecting to dev server at ${discoveredUrl}/projects...`);
          updateStatus(`Connecting to ${discoveredUrl}...`);
          await mainWindow.loadURL(`${discoveredUrl}/projects`);
          return;
        } catch (err) {
          console.warn(`[window] Failed loading ${discoveredUrl}/projects:`, err);
        }
      }

      await new Promise((r) => setTimeout(r, delayMs));
    }

    // If max retries reached and no dev server found
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow
        .loadURL(
          `data:text/html;charset=utf-8,${encodeURIComponent(buildDevServerNotFoundHtml(DEV_SERVER_URL))}`
        )
        .catch(() => {});
    }
  };

  // Launch initial flow
  if (IS_DEV) {
    showSplashScreen("Connecting to development server...");
    loadDevServerWithDiscovery(60, 1500);
    mainWindow.webContents.openDevTools({ mode: "detach" });
  } else {
    showSplashScreen("Connecting to Dezign2App...");
    currentAppUrl = PROD_SERVER_URL;
    const targetUrl = `${PROD_SERVER_URL}/projects`;
    await restoreSessionCookies(PROD_SERVER_URL);
    log(`[window] Production mode: connecting directly to ${targetUrl}`);
    await loadWithRetry(targetUrl, 20, 1500);
  }

  // Open external links in the system browser, not inside Electron
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (
      url &&
      (url.startsWith("http://") ||
        url.startsWith("https://") ||
        url.startsWith("mailto:"))
    ) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  return mainWindow;
}
