"use client";

export function isLocalEndpointUrl(baseURL?: string): boolean {
  if (!baseURL) return false;
  try {
    const parsed = new URL(baseURL.trim());
    const host = parsed.hostname.toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host === "0.0.0.0" ||
      host === "host.docker.internal"
    );
  } catch {
    return false;
  }
}

export function isElectronEngineAvailable(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(window.electronAPI?.isElectron && window.electronAPI.engine?.ensureRunning)
  );
}

export function isLocalWebOrigin(): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname.toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

export function canReachLocalhostEndpoints(): boolean {
  return isElectronEngineAvailable() || isLocalWebOrigin();
}

const DESKTOP_REQUIRED_MESSAGE =
  "Localhost AI endpoints require the Dezign2App Desktop app. In a web browser, enter a public HTTPS tunnel URL (e.g. cloudflared/ngrok) or switch to a cloud model.";

export async function resolveCanvasAiRequestTarget(params: {
  targetBaseUrl?: string;
  convexUrl?: string;
}): Promise<{
  fetchUrl: string;
  isDirectSidecar: boolean;
}> {
  const needsLocalAccess = isLocalEndpointUrl(params.targetBaseUrl);

  if (!needsLocalAccess) {
    return {
      fetchUrl: `${window.location.origin}/api/canvas-ai`,
      isDirectSidecar: false,
    };
  }

  if (isElectronEngineAvailable()) {
    const { url } = await window.electronAPI!.engine!.ensureRunning(
      params.convexUrl,
    );
    return {
      fetchUrl: `${url}/canvas-ai`,
      isDirectSidecar: true,
    };
  }

  if (isLocalWebOrigin()) {
    return {
      fetchUrl: `${window.location.origin}/api/canvas-ai`,
      isDirectSidecar: false,
    };
  }

  throw new Error(DESKTOP_REQUIRED_MESSAGE);
}

export interface DraftRequirementsResult {
  functional: string[];
  nonFunctional: string[];
  assumptions: string[];
}

export async function draftRequirementsWithRouting(params: {
  projectId?: string;
  phase?: number;
  instruction: string;
  existing: {
    functional: string[];
    nonFunctional: string[];
    assumptions: string[];
  };
  priorPhasesContext?: string;
  canvasStateContext?: string;
  targetBaseUrl?: string;
  llmConfig?: unknown;
  token?: string;
}): Promise<DraftRequirementsResult> {
  const needsLocalAccess = isLocalEndpointUrl(params.targetBaseUrl);
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;

  let fetchUrl = `${window.location.origin}/api/requirements-draft`;
  let isDirectSidecar = false;

  if (needsLocalAccess) {
    if (isElectronEngineAvailable()) {
      const { url } = await window.electronAPI!.engine!.ensureRunning(convexUrl);
      fetchUrl = `${url}/requirements/draft`;
      isDirectSidecar = true;
    } else if (!isLocalWebOrigin()) {
      throw new Error(DESKTOP_REQUIRED_MESSAGE);
    }
  }

  const res = await fetch(fetchUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(isDirectSidecar && params.token
        ? { Authorization: `Bearer ${params.token}` }
        : {}),
    },
    body: JSON.stringify({
      projectId: params.projectId,
      phase: params.phase,
      instruction: params.instruction,
      existing: params.existing,
      ...(params.priorPhasesContext
        ? { priorPhasesContext: params.priorPhasesContext }
        : {}),
      ...(params.canvasStateContext
        ? { canvasStateContext: params.canvasStateContext }
        : {}),
      ...(isDirectSidecar && convexUrl ? { convexUrl } : {}),
      ...(params.token ? { token: params.token } : {}),
      ...(params.llmConfig ? { llmConfig: params.llmConfig } : {}),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    requirements?: DraftRequirementsResult;
    error?: string;
  };

  if (!res.ok || !data.ok || !data.requirements) {
    throw new Error(
      data.error || `Failed to draft specifications (HTTP ${res.status})`,
    );
  }

  return data.requirements;
}

export async function discoverModelsWithRouting(params: {
  connectionId?: string;
  provider?: string;
  baseURL?: string;
  apiKey?: string;
  token?: string;
}): Promise<{
  ok: boolean;
  models?: Array<{ id: string }>;
  error?: string;
  httpStatus: number;
}> {
  const needsLocalAccess = isLocalEndpointUrl(params.baseURL);
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;

  if (needsLocalAccess && isElectronEngineAvailable()) {
    const { url } = await window.electronAPI!.engine!.ensureRunning(convexUrl);
    const res = await fetch(`${url}/models/discover`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(params.token ? { Authorization: `Bearer ${params.token}` } : {}),
      },
      body: JSON.stringify({
        ...(params.connectionId ? { connectionId: params.connectionId } : {}),
        provider: params.provider,
        baseURL: params.baseURL,
        ...(params.apiKey ? { apiKey: params.apiKey } : {}),
        convexUrl,
        token: params.token,
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      models?: Array<{ id: string }>;
      error?: string;
    };
    return {
      ok: Boolean(res.ok && data.ok),
      models: data.models,
      error: data.error,
      httpStatus: res.status,
    };
  }

  if (needsLocalAccess && !isLocalWebOrigin()) {
    return {
      ok: false,
      models: [],
      error: DESKTOP_REQUIRED_MESSAGE,
      httpStatus: 400,
    };
  }

  const res = await fetch("/api/ai-models", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(params.token ? { Authorization: `Bearer ${params.token}` } : {}),
    },
    body: JSON.stringify({
      ...(params.connectionId ? { connectionId: params.connectionId } : {}),
      provider: params.provider,
      baseURL: params.baseURL,
      ...(params.apiKey ? { apiKey: params.apiKey } : {}),
      token: params.token,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    models?: Array<{ id: string }>;
    error?: string;
  };
  return {
    ok: Boolean(res.ok && data.ok),
    models: data.models,
    error: data.error,
    httpStatus: res.status,
  };
}
