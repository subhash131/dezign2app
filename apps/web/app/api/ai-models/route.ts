import { NextRequest, NextResponse } from "next/server";
import { getAuthToken } from "@/lib/auth-server";

function getSystemDesignEngineUrl(): string | undefined {
  return (
    process.env.NEXT_PUBLIC_SYSTEM_DESIGN_ENGINE_URL ||
    process.env.SYSTEM_DESIGN_ENGINE_URL
  )?.replace(/\/+$/, "");
}

async function resolveBearerToken(req: NextRequest, bodyToken?: string): Promise<string | undefined> {
  const authHeader = req.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  if (bodyToken?.trim()) return bodyToken.trim();
  return await getAuthToken();
}

export async function GET(req: NextRequest) {
  const engineUrl = getSystemDesignEngineUrl();
  if (!engineUrl) {
    return NextResponse.json({
      available: false,
      configured: false,
      provider: "platform",
      model: "",
      fastModel: "",
      isLocal: false,
      error: "System Design Engine URL is not configured",
    });
  }

  try {
    const token = await resolveBearerToken(req);
    const res = await fetch(`${engineUrl}/models/info`, {
      method: "GET",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      cache: "no-store",
    });

    if (!res.ok) {
      return NextResponse.json({
        available: false,
        configured: false,
        provider: "platform",
        model: "",
        fastModel: "",
        isLocal: false,
        error: `Engine returned HTTP ${res.status}`,
      });
    }

    const data = await res.json();
    return NextResponse.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Engine unreachable";
    return NextResponse.json({
      available: false,
      configured: false,
      provider: "platform",
      model: "",
      fastModel: "",
      isLocal: false,
      error: message,
    });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      connectionId?: string;
      provider?: string;
      baseURL?: string;
      apiKey?: string;
      token?: string;
    };

    const engineUrl = getSystemDesignEngineUrl();
    if (!engineUrl) {
      return NextResponse.json(
        {
          ok: false,
          provider: body.provider || "custom",
          baseURL: body.baseURL || "",
          models: [],
          error:
            "System Design Engine URL is not configured (missing NEXT_PUBLIC_SYSTEM_DESIGN_ENGINE_URL).",
        },
        { status: 503 },
      );
    }

    const token = await resolveBearerToken(req, body.token);
    const res = await fetch(`${engineUrl}/models/discover`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        ...(body.connectionId ? { connectionId: body.connectionId } : {}),
        provider: body.provider,
        baseURL: body.baseURL,
        ...(body.apiKey ? { apiKey: body.apiKey } : {}),
        convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL,
        token,
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return NextResponse.json(
        {
          ok: false,
          provider: body.provider || "custom",
          baseURL: body.baseURL || "",
          models: [],
          error: text || `Engine returned HTTP ${res.status}`,
        },
        { status: res.status },
      );
    }

    const data = await res.json();
    return NextResponse.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Connection failed";
    return NextResponse.json(
      {
        ok: false,
        provider: "custom",
        baseURL: "",
        models: [],
        error: `Could not reach System Design Engine: ${message}`,
      },
      { status: 503 },
    );
  }
}
