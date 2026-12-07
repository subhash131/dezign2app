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
    backgroundColor: "#0d1117",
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
    mainWindow.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent(`
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="utf-8" />
            <title>Dezign2App</title>
            <style>
              * { box-sizing: border-box; }
              body {
                margin: 0;
                height: 100vh;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                background-color: #0d1117;
                color: #e6edf3;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                user-select: none;
                padding: 24px;
                overflow: hidden;
              }
              .container {
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                animation: fadeIn 0.4s ease-out;
              }
              .brand-mark {
                width: 56px;
                height: 56px;
                border-radius: 14px;
                background: #ffffff;
                color: #000000;
                display: flex;
                align-items: center;
                justify-content: center;
                margin-bottom: 18px;
                box-shadow: 0 8px 30px rgba(0, 0, 0, 0.45);
              }
              .brand-mark svg {
                width: 34px;
                height: 34px;
              }
              .spinner {
                width: 28px;
                height: 28px;
                border: 2.5px solid rgba(56, 189, 248, 0.15);
                border-top-color: #38bdf8;
                border-radius: 50%;
                animation: spin 0.8s linear infinite;
                margin-top: 16px;
                box-shadow: 0 0 16px rgba(56, 189, 248, 0.2);
              }
              @keyframes spin { to { transform: rotate(360deg); } }
              @keyframes fadeIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
              h2 {
                font-weight: 600;
                font-size: 20px;
                margin: 0 0 8px 0;
                letter-spacing: -0.02em;
                color: #f0f6fc;
              }
              p {
                color: #8b949e;
                margin: 0;
                font-size: 13px;
                max-width: 450px;
                text-align: center;
                line-height: 1.5;
                transition: opacity 0.2s;
              }
              .badge {
                display: inline-block;
                padding: 3px 8px;
                border-radius: 9999px;
                background: rgba(56, 189, 248, 0.1);
                border: 1px solid rgba(56, 189, 248, 0.25);
                color: #38bdf8;
                font-size: 11px;
                font-weight: 500;
                margin-bottom: 12px;
              }
            </style>
          </head>
          <body>
            <div class="container">
              <div class="brand-mark">
                <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M3.43934 8.56066C3.87868 9 4.58579 9 6 9C7.41421 9 8.12132 9 8.56066 8.56066C9 8.12132 9 7.41421 9 6C9 4.58579 9 3.87868 8.56066 3.43934C8.12132 3 7.41421 3 6 3C4.58579 3 3.87868 3 3.43934 3.43934C3 3.87868 3 4.58579 3 6C3 7.41421 3 8.12132 3.43934 8.56066Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  <path d="M15.4393 8.56066C15.8787 9 16.5858 9 18 9C19.4142 9 20.1213 9 20.5607 8.56066C21 8.12132 21 7.41421 21 6C21 4.58579 21 3.87868 20.5607 3.43934C20.1213 3 19.4142 3 18 3C16.5858 3 15.8787 3 15.4393 3.43934C15 3.87868 15 4.58579 15 6C15 7.41421 15 8.12132 15.4393 8.56066Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  <path d="M15.4393 20.5607C15.8787 21 16.5858 21 18 21C19.4142 21 20.1213 21 20.5607 20.5607C21 20.1213 21 19.4142 21 18C21 16.5858 21 15.8787 20.5607 15.4393C20.1213 15 19.4142 15 18 15C16.5858 15 15.8787 15 15.4393 15.4393C15 15.8787 15 16.5858 15 18C15 19.4142 15 20.1213 15.4393 20.5607Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  <path d="M3.43934 20.5607C3.87868 21 4.58579 21 6 21C7.41421 21 8.12132 21 8.56066 20.5607C9 20.1213 9 19.4142 9 18C9 16.5858 9 15.8787 8.56066 15.4393C8.12132 15 7.41421 15 6 15C4.58579 15 3.87868 15 3.43934 15.4393C3 15.8787 3 16.5858 3 18C3 19.4142 3 20.1213 3.43934 20.5607Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  <path d="M12 6H9" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  <path d="M15 18H12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  <path d="M18 12L18 9" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  <path d="M6 15L6 12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </div>
              <div class="badge">Desktop Workspace</div>
              <h2>Dezign2App</h2>
              <p id="status-text">${initialStatus}</p>
              <div class="spinner"></div>
            </div>
            <script>
              window.setStatus = (text) => {
                const el = document.getElementById("status-text");
                if (el) el.textContent = text;
              };
            </script>
          </body>
        </html>
      `)}`
    ).catch(() => {});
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
            mainWindow.loadURL(
              `data:text/html;charset=utf-8,${encodeURIComponent(`
                <!DOCTYPE html>
                <html>
                  <head>
                    <meta charset="utf-8" />
                    <title>Dezign2App - Connection Failed</title>
                    <style>
                      * { box-sizing: border-box; }
                      body {
                        margin: 0;
                        height: 100vh;
                        display: flex;
                        flex-direction: column;
                        align-items: center;
                        justify-content: center;
                        background-color: #0d1117;
                        color: #e6edf3;
                        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                        padding: 24px;
                        text-align: center;
                      }
                      .icon { font-size: 40px; margin-bottom: 16px; }
                      h2 { font-size: 20px; font-weight: 600; margin: 0 0 10px 0; color: #f87171; }
                      p { color: #8b949e; margin: 0 0 24px 0; font-size: 13px; max-width: 480px; line-height: 1.5; }
                      .btn {
                        background-color: #38bdf8;
                        color: #0d1117;
                        border: none;
                        padding: 10px 24px;
                        font-size: 13px;
                        font-weight: 600;
                        border-radius: 6px;
                        cursor: pointer;
                        transition: opacity 0.2s;
                      }
                      .btn:hover { opacity: 0.9; }
                    </style>
                  </head>
                  <body>
                    <div class="icon">⚠️</div>
                    <h2>Application Engine Unavailable</h2>
                    <p>Could not establish connection to the workspace engine at <code>${targetUrl}</code>. Please make sure the service is running.</p>
                    <button class="btn" onclick="window.location.href='${targetUrl}'">Retry Connection</button>
                  </body>
                </html>
              `)}`
            );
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
      mainWindow.loadURL(
        `data:text/html;charset=utf-8,${encodeURIComponent(`
          <!DOCTYPE html>
          <html>
            <head>
              <meta charset="utf-8" />
              <title>Dezign2App - Dev Server Not Found</title>
              <style>
                * { box-sizing: border-box; }
                body {
                  margin: 0;
                  height: 100vh;
                  display: flex;
                  flex-direction: column;
                  align-items: center;
                  justify-content: center;
                  background-color: #0d1117;
                  color: #e6edf3;
                  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                  padding: 24px;
                  text-align: center;
                }
                .icon { font-size: 40px; margin-bottom: 16px; }
                h2 { font-size: 20px; font-weight: 600; margin: 0 0 10px 0; color: #f87171; }
                p { color: #8b949e; margin: 0 0 24px 0; font-size: 13px; max-width: 480px; line-height: 1.5; }
                .retry-btn {
                  background: #238636;
                  color: #ffffff;
                  border: none;
                  padding: 10px 20px;
                  border-radius: 6px;
                  font-weight: 500;
                  font-size: 14px;
                  cursor: pointer;
                  transition: background 0.2s;
                }
                .retry-btn:hover { background: #2ea043; }
                .status-msg { color: #58a6ff; font-size: 12px; margin-top: 16px; }
              </style>
            </head>
            <body>
              <div class="icon">⚠️</div>
              <h2>Development Server Not Running</h2>
              <p>Waiting for Next.js dev server at <code>${DEV_SERVER_URL}</code>... Please ensure <code>pnpm dev</code> or <code>pnpm desktop:dev</code> is running.</p>
              <button class="retry-btn" onclick="window.location.reload()">Retry Connection</button>
              <div class="status-msg">Auto-reconnecting every 2 seconds...</div>
              <script>
                async function pollServer() {
                  try {
                    const res = await fetch('${DEV_SERVER_URL}/robots.txt');
                    if (res.ok) {
                      window.location.href = '${DEV_SERVER_URL}/projects';
                    }
                  } catch (e) {}
                }
                setInterval(pollServer, 2000);
                pollServer();
              </script>
            </body>
          </html>
        `)}`
      );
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
