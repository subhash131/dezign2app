export interface ResendRemoteDomain {
  id: string;
  name: string;
  status: string;
  region: string;
  sending: string;
  receiving: string;
}

export interface ResendConnectionResult {
  success: boolean;
  permission?: "full_access" | "sending_only";
  latencyMs?: number;
  domainsCount?: number;
  domains?: ResendRemoteDomain[];
  note?: string;
  error?: string;
}

interface ResendAuthContext {
  apiKey?: string;
  apiKeyEnv?: string;
}

async function postResendAction<T>(payload: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/email/resend", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    return {
      ...data,
      success: false,
      error: data.error || `Resend request failed (${res.status})`,
    } as T;
  }
  return data;
}

export async function testResendConnection(
  auth: ResendAuthContext,
): Promise<ResendConnectionResult> {
  return postResendAction<ResendConnectionResult>({
    action: "test",
    ...auth,
  });
}

export async function importResendDomains(
  auth: ResendAuthContext,
): Promise<ResendConnectionResult> {
  return postResendAction<ResendConnectionResult>({
    action: "import_domains",
    ...auth,
  });
}
