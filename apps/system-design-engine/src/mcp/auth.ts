import { Request } from "express";
import {
  AuthUpstreamError,
  fetchWithAuthRetry,
  isTransientAuthHttpStatus,
  resolveJwksUrl,
  verifyJwtWithJwks,
} from "../middleware/auth.js";

export { AuthUpstreamError };

export interface AuthContext {
  userId: string;
  orgId?: string;
  keyId?: string;
  projectId?: string;
  token: string;
}

export function extractAuthToken(req: Request): string | null {
  const rawHeader = req.headers.authorization;
  if (!rawHeader || !rawHeader.startsWith("Bearer ")) {
    return null;
  }

  const token = rawHeader.slice(7).trim();
  return token.length > 0 ? token : null;
}

async function validateConvexApiKey(key: string): Promise<{
  userId: string;
  orgId?: string;
  keyId: string;
  projectId?: string;
} | null> {
  const convexUrl = process.env.CONVEX_URL?.trim();
  if (!convexUrl) {
    console.error("[AUTH] CONVEX_URL is not set — cannot validate API key");
    throw new AuthUpstreamError("CONVEX_URL is not configured", 503);
  }

  const response = await fetchWithAuthRetry(
    `${convexUrl.replace(/\/+$/, "")}/api/query`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: "api_keys:validate",
        args: { key },
        format: "json",
      }),
    },
    { label: "Convex API key validation" },
  );

  if (!response.ok) {
    console.error(`[AUTH] Convex query failed with status ${response.status}`);
    throw new AuthUpstreamError(
      `Convex API key validation failed with status ${response.status}`,
      isTransientAuthHttpStatus(response.status) ? 503 : response.status,
    );
  }

  let data: {
    status?: string;
    errorMessage?: string;
    value?: {
      userId: string;
      orgId?: string;
      keyId: string;
      projectId?: string;
    } | null;
  };
  try {
    data = (await response.json()) as typeof data;
  } catch (err) {
    throw new AuthUpstreamError(
      `Invalid JSON from Convex API key validation: ${err instanceof Error ? err.message : String(err)}`,
      503,
    );
  }

  if (data.status === "success") {
    return data.value ?? null;
  }

  throw new AuthUpstreamError(
    `Convex API key query returned status "${data.status ?? "unknown"}"${data.errorMessage ? `: ${data.errorMessage}` : ""}`,
    503,
  );
}

export async function resolveAuth(token: string): Promise<AuthContext | null> {
  if (token.startsWith("sk_live_") || token.startsWith("sk_test_")) {
    const validationResult = await validateConvexApiKey(token);
    if (!validationResult) {
      return null;
    }
    return {
      userId: validationResult.userId,
      token,
      orgId: validationResult.orgId,
      keyId: validationResult.keyId,
      projectId: validationResult.projectId,
    };
  }

  if (token.includes(".")) {
    const jwksUrl = resolveJwksUrl();
    if (!jwksUrl) {
      console.error("[AUTH] Neither JWT_JWKS_URL nor CONVEX_URL is configured; cannot verify JWT");
      throw new AuthUpstreamError("Neither JWT_JWKS_URL nor CONVEX_URL is configured", 503);
    }

    try {
      const payload = await verifyJwtWithJwks(token, jwksUrl, process.env.JWT_ISSUER);
      if (payload.sub) {
        return {
          userId: payload.sub,
          orgId:
            typeof payload.org_id === "string"
              ? payload.org_id
              : typeof payload.orgId === "string"
                ? payload.orgId
                : undefined,
          token,
        };
      }
    } catch (err) {
      if (err instanceof AuthUpstreamError) {
        throw err;
      }
      console.warn("[AUTH] JWT verification failed:", err instanceof Error ? err.message : err);
      return null;
    }
  }

  return null;
}
