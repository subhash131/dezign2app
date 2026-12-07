function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const BRAND_MARK_SVG = `
  <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M3.43934 8.56066C3.87868 9 4.58579 9 6 9C7.41421 9 8.12132 9 8.56066 8.56066C9 8.12132 9 7.41421 9 6C9 4.58579 9 3.87868 8.56066 3.43934C8.12132 3 7.41421 3 6 3C4.58579 3 3.87868 3 3.43934 3.43934C3 3.87868 3 4.58579 3 6C3 7.41421 3 8.12132 3.43934 8.56066Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M15.4393 8.56066C15.8787 9 16.5858 9 18 9C19.4142 9 20.1213 9 20.5607 8.56066C21 8.12132 21 7.41421 21 6C21 4.58579 21 3.87868 20.5607 3.43934C20.1213 3 19.4142 3 18 3C16.5858 3 15.8787 3 15.4393 3.43934C15 3.87868 15 4.58579 15 6C15 7.41421 15 8.12132 15.4393 8.56066Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M15.4393 20.5607C15.8787 21 16.5858 21 18 21C19.4142 21 20.1213 21 20.5607 20.5607C21 20.1213 21 19.4142 21 18C21 16.5858 21 15.8787 20.5607 15.4393C20.1213 15 19.4142 15 18 15C16.5858 15 15.8787 15 15.4393 15.4393C15 15.8787 15 16.5858 15 18C15 19.4142 15 20.1213 15.4393 20.5607Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M3.43934 20.5607C3.87868 21 4.58579 21 6 21C7.41421 21 8.12132 21 8.56066 20.5607C9 20.1213 9 19.4142 9 18C9 16.5858 9 15.8787 8.56066 15.4393C8.12132 15 7.41421 15 6 15C4.58579 15 3.87868 15 3.43934 15.4393C3 15.8787 3 16.5858 3 18C3 19.4142 3 20.1213 3.43934 20.5607Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path class="connector" d="M12 6H9" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path class="connector" d="M15 18H12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path class="connector" d="M18 12L18 9" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path class="connector" d="M6 15L6 12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>
`;

const BASE_STYLES = `
  :root {
    color-scheme: dark;
  }
  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }
  body {
    height: 100vh;
    width: 100vw;
    display: flex;
    align-items: center;
    justify-content: center;
    background-color: #09090b;
    color: #fafafa;
    font-family: "Geist", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    user-select: none;
    overflow: hidden;
    position: relative;
    -webkit-font-smoothing: antialiased;
  }
  .bg-grid {
    position: fixed;
    inset: 0;
    background-image: radial-gradient(rgba(255, 255, 255, 0.085) 1px, transparent 1px);
    background-size: 24px 24px;
    mask-image: radial-gradient(ellipse 68% 60% at 50% 48%, #000 15%, transparent 80%);
    -webkit-mask-image: radial-gradient(ellipse 68% 60% at 50% 48%, #000 15%, transparent 80%);
    pointer-events: none;
  }
  .bg-glow {
    position: fixed;
    inset: 0;
    background:
      radial-gradient(ellipse 52% 42% at 50% 38%, rgba(255, 255, 255, 0.045), transparent 72%),
      radial-gradient(ellipse 40% 32% at 50% 56%, rgba(99, 102, 241, 0.04), transparent 75%);
    pointer-events: none;
  }
  .card {
    position: relative;
    z-index: 1;
    width: min(410px, calc(100vw - 32px));
    padding: 36px 30px 28px;
    border-radius: 20px;
    background: linear-gradient(180deg, rgba(24, 24, 27, 0.84) 0%, rgba(15, 15, 18, 0.92) 100%);
    border: 1px solid rgba(255, 255, 255, 0.08);
    box-shadow:
      0 28px 70px -16px rgba(0, 0, 0, 0.78),
      0 0 0 1px rgba(0, 0, 0, 0.4),
      inset 0 1px 0 rgba(255, 255, 255, 0.07);
    backdrop-filter: blur(20px);
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    animation: cardEnter 0.4s cubic-bezier(0.16, 1, 0.3, 1) both;
  }
  @keyframes cardEnter {
    from {
      opacity: 0;
      transform: translateY(10px) scale(0.985);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 4px 10px;
    border-radius: 9999px;
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid rgba(255, 255, 255, 0.09);
    color: #d4d4d8;
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.015em;
    margin-bottom: 14px;
  }
  .pill svg {
    width: 12px;
    height: 12px;
    color: #a1a1aa;
  }
  .pill.pill-danger {
    background: rgba(239, 68, 68, 0.09);
    border-color: rgba(239, 68, 68, 0.24);
    color: #fca5a5;
  }
  .pill.pill-amber {
    background: rgba(245, 158, 11, 0.09);
    border-color: rgba(245, 158, 11, 0.24);
    color: #fcd34d;
  }
  h1, h2 {
    font-size: 21px;
    font-weight: 600;
    letter-spacing: -0.028em;
    color: #fafafa;
    line-height: 1.25;
  }
  .subtitle {
    margin-top: 8px;
    color: #a1a1aa;
    font-size: 13px;
    line-height: 1.55;
    max-width: 340px;
  }
  code {
    font-family: "Geist Mono", "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11.5px;
    padding: 2px 6px;
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.08);
    color: #e4e4e7;
    user-select: text;
  }
  .btn-primary {
    margin-top: 22px;
    width: 100%;
    height: 38px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    border: none;
    border-radius: 10px;
    background: #fafafa;
    color: #09090b;
    font-family: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 0.15s ease, transform 0.12s ease, box-shadow 0.15s ease;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.35), 0 0 0 1px rgba(255, 255, 255, 0.12);
  }
  .btn-primary:hover {
    background: #e4e4e7;
  }
  .btn-primary:active {
    transform: scale(0.985);
  }
  .btn-primary svg {
    width: 14px;
    height: 14px;
  }
`;

function wrapPage(title: string, extraStyles: string, bodyContent: string): string {
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(title)}</title>
    <style>
      ${BASE_STYLES}
      ${extraStyles}
    </style>
  </head>
  <body>
    <div class="bg-grid" aria-hidden="true"></div>
    <div class="bg-glow" aria-hidden="true"></div>
    <main class="card">
      ${bodyContent}
    </main>
  </body>
</html>`;
}

export function buildSplashHtml(initialStatus: string): string {
  const extraStyles = `
    .logo-stage {
      position: relative;
      width: 68px;
      height: 68px;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 20px;
    }
    .logo-ring {
      position: absolute;
      inset: 0;
      border-radius: 20px;
      border: 1px solid rgba(255, 255, 255, 0.1);
      background: radial-gradient(circle, rgba(255, 255, 255, 0.04) 0%, transparent 72%);
      animation: ringPulse 2.8s ease-in-out infinite;
    }
    @keyframes ringPulse {
      0%, 100% {
        transform: scale(1);
        opacity: 0.7;
      }
      50% {
        transform: scale(1.06);
        opacity: 0.25;
      }
    }
    .brand-mark {
      position: relative;
      width: 50px;
      height: 50px;
      border-radius: 13px;
      background: #ffffff;
      color: #09090b;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow:
        0 10px 28px rgba(0, 0, 0, 0.55),
        0 0 0 1px rgba(255, 255, 255, 0.14);
    }
    .brand-mark svg {
      width: 29px;
      height: 29px;
    }
    .brand-mark .connector {
      animation: connectorPulse 1.8s ease-in-out infinite;
    }
    @keyframes connectorPulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.38; }
    }
    .status-dot {
      width: 6px;
      height: 6px;
      border-radius: 9999px;
      background: #10b981;
      box-shadow: 0 0 8px rgba(16, 185, 129, 0.65);
      animation: dotPulse 1.8s ease-in-out infinite;
    }
    @keyframes dotPulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.45; transform: scale(0.82); }
    }
    .tagline {
      margin-top: 6px;
      font-size: 12.5px;
      color: #71717a;
      letter-spacing: -0.005em;
    }
    .progress-section {
      width: 100%;
      margin-top: 26px;
      padding-top: 18px;
      border-top: 1px solid rgba(255, 255, 255, 0.06);
      display: flex;
      flex-direction: column;
      gap: 11px;
    }
    .progress-track {
      position: relative;
      width: 100%;
      height: 3px;
      border-radius: 9999px;
      background: rgba(255, 255, 255, 0.07);
      overflow: hidden;
    }
    .progress-fill {
      position: absolute;
      inset: 0 auto 0 0;
      width: 0%;
      border-radius: 9999px;
      background: linear-gradient(90deg, rgba(255, 255, 255, 0.35), rgba(255, 255, 255, 0.9));
      transition: width 0.35s cubic-bezier(0.16, 1, 0.3, 1);
      opacity: 0;
    }
    .progress-fill.is-active {
      opacity: 1;
    }
    .progress-shimmer {
      position: absolute;
      top: 0;
      bottom: 0;
      width: 42%;
      border-radius: 9999px;
      background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.78), transparent);
      animation: shimmerSlide 1.55s cubic-bezier(0.4, 0, 0.2, 1) infinite;
    }
    @keyframes shimmerSlide {
      0% { transform: translateX(-120%); }
      100% { transform: translateX(260%); }
    }
    .status-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 20px;
    }
    .status-label {
      color: #a1a1aa;
      font-size: 12px;
      line-height: 1.4;
      text-align: left;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .attempt-badge {
      display: none;
      flex-shrink: 0;
      padding: 2px 7px;
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.08);
      color: #d4d4d8;
      font-family: "Geist Mono", "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.02em;
    }
    .attempt-badge.visible {
      display: inline-block;
    }
  `;

  const bodyContent = `
    <div class="logo-stage">
      <div class="logo-ring" aria-hidden="true"></div>
      <div class="brand-mark">${BRAND_MARK_SVG}</div>
    </div>
    <div class="pill">
      <span class="status-dot" aria-hidden="true"></span>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16"/>
      </svg>
      <span>Desktop Workspace</span>
    </div>
    <h1>Dezign2App</h1>
    <p class="tagline">System architecture to production code</p>
    <div class="progress-section">
      <div class="progress-track" role="progressbar" aria-label="Workspace connection progress">
        <div id="progress-fill" class="progress-fill"></div>
        <div class="progress-shimmer"></div>
      </div>
      <div class="status-row">
        <span id="status-text" class="status-label">${escapeHtml(initialStatus)}</span>
        <span id="attempt-badge" class="attempt-badge"></span>
      </div>
    </div>
    <script>
      window.setStatus = (text) => {
        const labelEl = document.getElementById("status-text");
        const badgeEl = document.getElementById("attempt-badge");
        const fillEl = document.getElementById("progress-fill");
        const raw = String(text || "");
        const match = raw.match(/^(.*?)\\s*\\(attempt\\s+(\\d+)\\/(\\d+)\\)\\.{0,3}\\s*$/i);
        if (match) {
          const cleanLabel = (match[1] || "Connecting").trim() + "...";
          const current = parseInt(match[2], 10);
          const total = parseInt(match[3], 10);
          if (labelEl) labelEl.textContent = cleanLabel;
          if (badgeEl) {
            badgeEl.textContent = current + " / " + total;
            badgeEl.classList.add("visible");
          }
          if (fillEl && total > 0) {
            const pct = Math.min(100, Math.max(4, Math.round((current / total) * 100)));
            fillEl.style.width = pct + "%";
            fillEl.classList.add("is-active");
          }
        } else {
          if (labelEl) labelEl.textContent = raw;
          if (badgeEl) badgeEl.classList.remove("visible");
          if (fillEl) {
            fillEl.classList.remove("is-active");
            fillEl.style.width = "0%";
          }
        }
      };
      window.setStatus(${JSON.stringify(initialStatus)});
    </script>
  `;

  return wrapPage("Dezign2App", extraStyles, bodyContent);
}

export function buildConnectionFailedHtml(targetUrl: string): string {
  const safeUrl = escapeHtml(targetUrl);
  const extraStyles = `
    .icon-box {
      width: 48px;
      height: 48px;
      border-radius: 13px;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 18px;
      background: rgba(239, 68, 68, 0.1);
      border: 1px solid rgba(239, 68, 68, 0.22);
      color: #f87171;
    }
    .icon-box svg {
      width: 22px;
      height: 22px;
    }
  `;

  const bodyContent = `
    <div class="icon-box" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/>
        <path d="M12 9v4"/>
        <path d="M12 17h.01"/>
      </svg>
    </div>
    <div class="pill pill-danger">Connection Failed</div>
    <h2>Application Engine Unavailable</h2>
    <p class="subtitle">
      Could not establish a connection to the workspace engine at <code>${safeUrl}</code>. Verify the service is running and try again.
    </p>
    <button class="btn-primary" onclick="window.location.href=${escapeHtml(JSON.stringify(targetUrl))}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/>
        <path d="M21 3v5h-5"/>
        <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/>
        <path d="M8 16H3v5"/>
      </svg>
      <span>Retry Connection</span>
    </button>
  `;

  return wrapPage("Dezign2App - Connection Failed", extraStyles, bodyContent);
}

export function buildDevServerNotFoundHtml(devServerUrl: string): string {
  const safeUrl = escapeHtml(devServerUrl);
  const extraStyles = `
    .icon-box {
      width: 48px;
      height: 48px;
      border-radius: 13px;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 18px;
      background: rgba(245, 158, 11, 0.1);
      border: 1px solid rgba(245, 158, 11, 0.22);
      color: #fbbf24;
    }
    .icon-box svg {
      width: 22px;
      height: 22px;
    }
    .reconnect-bar {
      margin-top: 16px;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      color: #71717a;
    }
    .pulse-dot {
      width: 6px;
      height: 6px;
      border-radius: 9999px;
      background: #fbbf24;
      animation: dotPulse 1.6s ease-in-out infinite;
    }
    @keyframes dotPulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.35; }
    }
  `;

  const bodyContent = `
    <div class="icon-box" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="4 17 10 11 4 5"/>
        <line x1="12" x2="20" y1="19" y2="19"/>
      </svg>
    </div>
    <div class="pill pill-amber">Dev Server Offline</div>
    <h2>Development Server Not Running</h2>
    <p class="subtitle">
      Waiting for the Next.js dev server at <code>${safeUrl}</code>. Start it with <code>pnpm dev</code> or <code>pnpm desktop:dev</code>.
    </p>
    <button class="btn-primary" onclick="window.location.reload()">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/>
        <path d="M21 3v5h-5"/>
        <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/>
        <path d="M8 16H3v5"/>
      </svg>
      <span>Retry Connection</span>
    </button>
    <div class="reconnect-bar">
      <span class="pulse-dot" aria-hidden="true"></span>
      <span>Auto-reconnecting every 2 seconds...</span>
    </div>
    <script>
      async function pollServer() {
        try {
          const res = await fetch(${JSON.stringify(`${devServerUrl}/robots.txt`)});
          if (res.ok) {
            window.location.href = ${JSON.stringify(`${devServerUrl}/projects`)};
          }
        } catch (e) {}
      }
      setInterval(pollServer, 2000);
      pollServer();
    </script>
  `;

  return wrapPage("Dezign2App - Dev Server Not Found", extraStyles, bodyContent);
}
