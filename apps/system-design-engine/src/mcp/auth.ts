import { Request } from "express";
import { resolveJwksUrl, verifyJwtWithJwks } from "../middleware/auth.js";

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
    return null;
  }

  try {
    const response = await fetch(`${convexUrl.replace(/\/+$/, "")}/api/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: "api_keys:validate",
        args: { key },
        format: "json",
      }),
    });

    if (!response.ok) {
      console.error(`[AUTH] Convex query failed with status ${response.status}`);
      return null;
    }

    const data = (await response.json()) as {
      status?: string;
      value?: {
        userId: string;
        orgId?: string;
        keyId: string;
        projectId?: string;
      } | null;
    };

    if (data.status === "success" && data.value) {
      return data.value;
    }

    return null;
  } catch (err) {
    console.error("[AUTH] Error validating API key:", err);
    return null;
  }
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
      console.error("[AUTH] Neither JWT_JWKS_URL nor CONVEX_URL is configured; rejecting JWT");
      return null;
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
      console.warn("[AUTH] JWT verification failed:", err instanceof Error ? err.message : err);
      return null;
    }
  }

  return null;
}
