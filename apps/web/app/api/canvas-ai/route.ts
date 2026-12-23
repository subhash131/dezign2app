import { NextRequest } from "next/server";
import type { CanvasAiRequestPayload } from "@workspace/types";
import { getAuthToken } from "@/lib/auth-server";
import { getServerSystemDesignEngineUrl } from "@/lib/ai/engineUrl";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Partial<CanvasAiRequestPayload>;
    const {
      projectId,
      chatId,
      phase,
      canvasStateContext,
      references,
      knownNodeIds,
      token,
      viewportCenter,
      llmConfig,
    } = body;

    if (!projectId || !chatId) {
      return new Response("Missing required fields", { status: 400 });
    }

    const resolvedToken = token || (await getAuthToken());

    // Proxy the request to the system-design-engine
    const systemDesignEngineUrl = getServerSystemDesignEngineUrl();

    if (!systemDesignEngineUrl) {
      return new Response(
        "System Design Engine service is not configured (missing NEXT_PUBLIC_SYSTEM_DESIGN_ENGINE_URL)",
        { status: 503 },
      );
    }

    const upstreamPayload: CanvasAiRequestPayload = {
      projectId,
      chatId,
      ...(typeof phase === "number" ? { phase } : {}),
      ...(canvasStateContext !== undefined ? { canvasStateContext } : {}),
      ...(Array.isArray(references) && references.length > 0
        ? { references }
        : {}),
      ...(Array.isArray(knownNodeIds) ? { knownNodeIds } : {}),
      convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL,
      token: resolvedToken,
      ...(viewportCenter ? { viewportCenter } : {}),
      ...(llmConfig ? { llmConfig } : {}),
    };

    let response: Response;
    try {
      response = await fetch(`${systemDesignEngineUrl}/canvas-ai`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(resolvedToken ? { Authorization: `Bearer ${resolvedToken}` } : {}),
        },
        body: JSON.stringify(upstreamPayload),
      });
    } catch (fetchError) {
      const cause =
        fetchError instanceof Error &&
        "cause" in fetchError &&
        fetchError.cause &&
        typeof fetchError.cause === "object"
          ? (fetchError.cause as { code?: string; message?: string })
          : undefined;
      const detail = cause?.code || cause?.message || (fetchError instanceof Error ? fetchError.message : "fetch failed");
      console.error("System Design Engine connection failed:", systemDesignEngineUrl, fetchError);
      return new Response(
        `System Design Engine is unreachable at ${systemDesignEngineUrl} (${detail}). Ensure the system-design-engine server is running.`,
        { status: 503 },
      );
    }

    if (!response.ok) {
      const errorText = await response.text();
      console.error("System Design Engine error:", response.status, errorText);
      return new Response(errorText || "Error from backend AI service", {
        status: response.status,
      });
    }

    // We can just stream the response body directly back to the client
    return new Response(response.body, {
      headers: {
        "Content-Type": "application/x-ndjson",
        "Cache-Control": "no-cache",
      },
    });
  } catch (error) {
    console.error("API error:", error);
    const cause =
      error instanceof Error &&
      "cause" in error &&
      error.cause &&
      typeof error.cause === "object"
        ? (error.cause as { code?: string; message?: string })
        : undefined;
    const causeDetail = [cause?.code, cause?.message].filter(Boolean).join(" ");
    const baseMsg =
      error instanceof Error ? error.message : "Internal Server Error";
    const message = causeDetail ? `${baseMsg} (${causeDetail})` : baseMsg;
    return new Response(message, { status: 500 });
  }
}
