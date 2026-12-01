import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";

export interface ResendRemoteDomain {
  id: string;
  name: string;
  status: string;
  region: string;
  sending: string;
  receiving: string;
}

function resolveResendApiKey(body: { apiKey?: string; apiKeyEnv?: string }): string {
  return (
    (body.apiKey && body.apiKey.trim()) ||
    (body.apiKeyEnv ? process.env[body.apiKeyEnv]?.trim() : undefined) ||
    process.env.RESEND_API_KEY?.trim() ||
    ""
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      action?: string;
      apiKey?: string;
      apiKeyEnv?: string;
    };
    const action = String(body?.action || "test");
    const apiKey = resolveResendApiKey(body || {});

    if (!apiKey) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Resend API key is missing. Enter your API key or save it to .env first.",
        },
        { status: 400 },
      );
    }

    const resend = new Resend(apiKey);

    if (action === "test" || action === "import_domains") {
      const start = Date.now();
      const { data, error } = await resend.domains.list();
      const latencyMs = Date.now() - start;

      if (error) {
        if (error.name === "restricted_api_key") {
          return NextResponse.json({
            success: true,
            permission: "sending_only",
            latencyMs,
            domainsCount: 0,
            domains: [],
            note: "API key verified (Sending-only key; Full Access key required to list domains).",
          });
        }

        return NextResponse.json(
          {
            success: false,
            error: error.message || "Resend API connection failed",
          },
          { status: error.statusCode && error.statusCode >= 400 ? error.statusCode : 400 },
        );
      }

      const domains: ResendRemoteDomain[] = (data?.data || []).map((d) => ({
        id: d.id,
        name: d.name,
        status: d.status,
        region: d.region,
        sending: d.capabilities?.sending || "disabled",
        receiving: d.capabilities?.receiving || "disabled",
      }));

      return NextResponse.json({
        success: true,
        permission: "full_access",
        latencyMs,
        domainsCount: domains.length,
        domains,
      });
    }

    return NextResponse.json(
      { success: false, error: `Unsupported Resend action: ${action}` },
      { status: 400 },
    );
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Resend API error",
      },
      { status: 500 },
    );
  }
}
