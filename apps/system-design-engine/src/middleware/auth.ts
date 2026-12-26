import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";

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

async function fetchJWKS(jwksUrl: string, forceRefresh = false): Promise<JWK[]> {
  const now = Date.now();
  if (!forceRefresh && cachedKeys.length > 0 && now - cacheTimestamp < JWKS_CACHE_TTL_MS) {
    return cachedKeys;
  }

  const res = await fetch(jwksUrl);
  if (!res.ok) {
    throw new Error(`Failed to fetch JWKS (${res.status})`);
  }
  const data = (await res.json()) as { keys?: JWK[] };
  if (!Array.isArray(data.keys)) {
    throw new Error("Invalid JWKS response: missing keys array");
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

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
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
    const message = err instanceof Error ? err.message : "Unauthorized";
    res.status(401).json({ error: message });
  }
}
