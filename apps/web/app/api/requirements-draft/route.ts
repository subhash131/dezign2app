import { NextRequest, NextResponse } from "next/server";
import { getAuthToken } from "@/lib/auth-server";
import { getServerSystemDesignEngineUrl } from "@/lib/ai/engineUrl";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      projectId?: string;
      phase?: number;
      instruction?: string;
      existing?: {
        functional?: string[];
        nonFunctional?: string[];
        assumptions?: string[];
      };
      priorPhasesContext?: string;
      canvasStateContext?: string;
      token?: string;
      llmConfig?: unknown;
    };

    if (!body?.instruction || !body.instruction.trim()) {
      return NextResponse.json(
        { ok: false, error: "Missing instruction" },
        { status: 400 },
      );
    }

    const resolvedToken = body.token || (await getAuthToken());
    const systemDesignEngineUrl = getServerSystemDesignEngineUrl();

    if (!systemDesignEngineUrl) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "System Design Engine service is not configured (missing NEXT_PUBLIC_SYSTEM_DESIGN_ENGINE_URL)",
        },
        { status: 503 },
      );
    }

    let response: Response;
    try {
      response = await fetch(`${systemDesignEngineUrl}/requirements/draft`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(resolvedToken ? { Authorization: `Bearer ${resolvedToken}` } : {}),
        },
        body: JSON.stringify({
          ...body,
          convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL,
          token: resolvedToken,
        }),
      });
    } catch (fetchError) {
      const cause =
        fetchError instanceof Error &&
        "cause" in fetchError &&
        fetchError.cause &&
        typeof fetchError.cause === "object"
          ? (fetchError.cause as { code?: string; message?: string })
          : undefined;
      const detail =
        cause?.code ||
        cause?.message ||
        (fetchError instanceof Error ? fetchError.message : "fetch failed");
      return NextResponse.json(
        {
          ok: false,
          error: `System Design Engine is unreachable at ${systemDesignEngineUrl} (${detail}).`,
        },
        { status: 503 },
      );
    }

    const data = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    return NextResponse.json(data, { status: response.status });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Internal Server Error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
