import crypto from "node:crypto";
import type {
  Request,
  Response as ExpressResponse,
  NextFunction,
} from "express";

interface JWK {
  kid?: string;
  kty: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
  crv?: string;
  x?: string;
  y?: string;
}

export interface JWTPayload {
  sub?: string;
  iss?: string;
  exp?: number;
  nbf?: number;
  [key: string]: unknown;
}

const JWKS_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
let cachedKeys: JWK[] = [];
let cacheTimestamp = 0;

export class AuthUpstreamError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 503) {
    super(message);
    this.name = "AuthUpstreamError";
    this.statusCode = statusCode;
  }
}

export interface AuthFetchRetryOptions {
  maxAttempts?: number;
  retryDelayMs?: number;
  timeoutMs?: number;
  label?: string;
}

export function isTransientAuthHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

export function resetJwksCache(): void {
  cachedKeys = [];
  cacheTimestamp = 0;
}

export async function fetchWithAuthRetry(
  url: string,
  init?: RequestInit,
  options: AuthFetchRetryOptions = {},
): Promise<Response> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? 150);
  const timeoutMs = Math.max(1, options.timeoutMs ?? 8_000);
  const label = options.label ?? "Upstream auth";

  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        ...init,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!isTransientAuthHttpStatus(response.status) || attempt === maxAttempts) {
        return response;
      }

      await response.body?.cancel().catch(() => {});
      console.warn(
        `[AUTH] ${label} returned HTTP ${response.status} (attempt ${attempt}/${maxAttempts}), retrying...`,
      );
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      const detail = err instanceof Error ? err.message : String(err);
      if (attempt === maxAttempts) {
        throw new AuthUpstreamError(
          `${label} failed after ${maxAttempts} attempts: ${detail}`,
          503,
        );
      }
      console.warn(
        `[AUTH] ${label} request failed on attempt ${attempt}/${maxAttempts} (${detail}), retrying...`,
      );
    }

    if (retryDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt));
    }
  }

  throw new AuthUpstreamError(
    `${label} failed after ${maxAttempts} attempts${lastError instanceof Error ? `: ${lastError.message}` : ""}`,
    503,
  );
}

async function fetchJWKS(jwksUrl: string, forceRefresh = false): Promise<JWK[]> {
  const now = Date.now();
  if (!forceRefresh && cachedKeys.length > 0 && now - cacheTimestamp < JWKS_CACHE_TTL_MS) {
    return cachedKeys;
  }

  const res = await fetchWithAuthRetry(jwksUrl, undefined, { label: "JWKS" });
  if (!res.ok) {
    throw new AuthUpstreamError(
      `Failed to fetch JWKS (${res.status})`,
      isTransientAuthHttpStatus(res.status) ? 503 : res.status,
    );
  }

  let data: { keys?: JWK[] };
  try {
    data = (await res.json()) as { keys?: JWK[] };
  } catch (err) {
    throw new AuthUpstreamError(
      `Invalid JWKS JSON response: ${err instanceof Error ? err.message : String(err)}`,
      503,
    );
  }

  if (!Array.isArray(data.keys)) {
    throw new AuthUpstreamError("Invalid JWKS response: missing keys array", 503);
  }

  cachedKeys = data.keys;
  cacheTimestamp = now;
  return cachedKeys;
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + "=".repeat(padLen), "base64");
}

export async function verifyJwtWithJwks(token: string, jwksUrl: string, expectedIssuer?: string): Promise<JWTPayload> {
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid JWT format");
  }

  const [headerB64, payloadB64, signatureB64] = parts as [string, string, string];
  const header = JSON.parse(base64UrlDecode(headerB64).toString("utf8")) as { alg?: string; kid?: string };
  const payload = JSON.parse(base64UrlDecode(payloadB64).toString("utf8")) as JWTPayload;

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp === "number" && payload.exp < nowSec) {
    throw new Error("Token expired");
  }
  if (typeof payload.nbf === "number" && payload.nbf > nowSec) {
    throw new Error("Token not yet valid");
  }
  if (expectedIssuer && payload.iss !== expectedIssuer) {
    throw new Error("Invalid token issuer");
  }

  let keys = await fetchJWKS(jwksUrl);
  let jwk = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];
  if (!jwk && header.kid) {
    keys = await fetchJWKS(jwksUrl, true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) {
    throw new Error("Matching JWK not found");
  }

  const publicKey = crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: "jwk" });
  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, "utf8");
  const signature = base64UrlDecode(signatureB64);

  const algMap: Record<string, string> = {
    RS256: "RSA-SHA256",
    RS384: "RSA-SHA384",
    RS512: "RSA-SHA512",
    ES256: "SHA256",
    ES384: "SHA384",
    ES512: "SHA512",
  };
  const nodeAlg = header.alg ? algMap[header.alg] : undefined;
  if (!nodeAlg) {
    throw new Error(`Unsupported JWT algorithm: ${header.alg ?? "none"}`);
  }

  const isValid = crypto.verify(nodeAlg, signingInput, publicKey, signature);
  if (!isValid) {
    throw new Error("Invalid JWT signature");
  }

  return payload;
}

function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  if (typeof req.body?.token === "string" && req.body.token.includes(".")) {
    return req.body.token.trim();
  }
  return null;
}

export function resolveJwksUrl(): string | null {
  if (process.env.JWT_JWKS_URL) {
    return process.env.JWT_JWKS_URL;
  }
  const siteUrl =
    process.env.CONVEX_SITE_URL ||
    (process.env.CONVEX_URL
      ? process.env.CONVEX_URL.replace(".convex.cloud", ".convex.site")
      : "");
  if (!siteUrl) return null;
  return `${siteUrl.replace(/\/+$/, "")}/api/auth/convex/jwks`;
}

export async function requireAuth(req: Request, res: ExpressResponse, next: NextFunction): Promise<void> {
  if (process.env.ALLOW_UNAUTHENTICATED === "true") {
    next();
    return;
  }

  const jwksUrl = resolveJwksUrl();
  if (!jwksUrl) {
    console.error("[AUTH] Neither JWT_JWKS_URL nor CONVEX_URL is configured; rejecting request");
    res.status(500).json({ error: "Server auth is not configured" });
    return;
  }

  const token = extractToken(req);
  if (!token) {
    res.status(401).json({ error: "Missing authentication token" });
    return;
  }

  try {
    const payload = await verifyJwtWithJwks(token, jwksUrl, process.env.JWT_ISSUER);
    res.locals.auth = payload;
    next();
  } catch (err) {
    if (err instanceof AuthUpstreamError) {
      console.error("[AUTH] Upstream auth unavailable:", err.message);
      res.setHeader("Retry-After", "1");
      res.status(503).json({ error: "Authentication service temporarily unavailable" });
      return;
    }
    const message = err instanceof Error ? err.message : "Unauthorized";
    res.status(401).json({ error: message });
  }
}
