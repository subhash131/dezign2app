export function normalizeSystemDesignEngineUrl(
  raw?: string,
): string | undefined {
  const trimmed = raw?.trim().replace(/\/+$/, "");
  if (!trimmed) return undefined;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;

  const isLocalHost =
    /^(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(?::\d+)?(?:\/|$)/i.test(
      trimmed,
    );
  return `${isLocalHost ? "http" : "https"}://${trimmed}`;
}

export function getServerSystemDesignEngineUrl(): string | undefined {
  return normalizeSystemDesignEngineUrl(
    process.env.NEXT_PUBLIC_SYSTEM_DESIGN_ENGINE_URL ||
      process.env.SYSTEM_DESIGN_ENGINE_URL,
  );
}
