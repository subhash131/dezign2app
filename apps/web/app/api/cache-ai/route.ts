import { NextRequest, NextResponse } from "next/server";
import { getAuthToken } from "@/lib/auth-server";
import { getServerSystemDesignEngineUrl } from "@/lib/ai/engineUrl";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { description, projectId, nodeId } = body;

    if (!description) {
      return NextResponse.json(
        { error: "Missing description" },
        { status: 400 },
      );
    }

    const systemDesignEngineUrl = getServerSystemDesignEngineUrl();

    if (!systemDesignEngineUrl) {
      return NextResponse.json(
        { error: "System Design Engine service is not configured (missing NEXT_PUBLIC_SYSTEM_DESIGN_ENGINE_URL)" },
        { status: 503 },
      );
    }

    const token = await getAuthToken();

    const response = await fetch(
      `${systemDesignEngineUrl}/generate-cache-config`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          description,
          projectId,
          nodeId,
          token,
          convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL,
        }),
      },
    );

    if (!response.ok) {
      console.error("System Design Engine error:", await response.text());
      return NextResponse.json(
        { error: "Error from backend AI service" },
        { status: response.status },
      );
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (error) {
    console.error("API error:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
