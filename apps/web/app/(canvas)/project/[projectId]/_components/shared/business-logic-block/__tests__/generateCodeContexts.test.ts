import { describe, it, expect, vi, afterEach } from "vitest";
import {
  generateSyncedAuthHookCode,
  generateSyncedMiddlewareCode,
  generateSyncedLangGraphHookCode,
  resolveFallbackCode,
  generateCodeWithAIResult,
} from "../generator";

describe("BusinessLogicBlock & AuthHook code generation helpers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("generates Better Auth endpoint and db hook fallback code", () => {
    const beforeEp = generateSyncedAuthHookCode({
      contextType: "auth_hook",
      prompt: "Block disposable emails",
      authHook: {
        hookType: "endpoint",
        event: "/sign-up",
        phase: "before",
      },
    });
    expect(beforeEp).toContain('ctx.path === "/sign-up"');
    expect(beforeEp).toContain("Block disposable emails");
    expect(beforeEp).toContain("BAD_REQUEST");

    const dbHook = generateSyncedAuthHookCode({
      contextType: "auth_hook",
      prompt: "Assign default role",
      authHook: {
        hookType: "db",
        model: "user",
        operation: "create",
        phase: "before",
      },
    });
    expect(dbHook).toContain("async (user, ctx) =>");
    expect(dbHook).toContain("Assign default role");
    expect(dbHook).toContain("return { data: { ...user } };");
  });

  it("generates middleware and langgraph fallback code without Express route stubs", () => {
    const mw = generateSyncedMiddlewareCode({
      contextType: "middleware",
      prompt: "Log timing",
    });
    expect(mw).toContain("const response = await next();");
    expect(mw).toContain("Log timing");
    expect(mw).not.toContain("res.status");

    const pre = resolveFallbackCode({
      contextType: "langgraph",
      langGraphPhase: "pre_invoke",
      prompt: "Ensure userId header",
    });
    expect(pre).toContain("Ensure userId header");
    expect(pre).toContain("Invalid graph input state");

    const post = generateSyncedLangGraphHookCode({
      contextType: "langgraph",
      langGraphPhase: "post_invoke",
      prompt: "Trim messages",
    });
    expect(post).toContain("Trim messages");
    expect(post).toContain("if (!result)");
  });

  it("resolves transformer fallback using inputSchema and packageImports", () => {
    const code = resolveFallbackCode({
      contextType: "transformer",
      functionName: "formatOrder",
      prompt: "Format order total",
      inputSchema: [{ name: "totalCents", type: "number" }],
      returnSchema: [{ name: "formatted", type: "string" }],
    });
    expect(code).toContain("Format order total");
    expect(code).toContain("formatted: totalCents");
    expect(code).not.toContain("res.status");
  });

  it("returns AI response metadata when /api/generate-code succeeds", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => ({ code: "return { ok: true };", source: "engine" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await generateCodeWithAIResult({
      contextType: "transformer",
      functionName: "checkOrder",
      prompt: "Return ok true",
      llmConfig: { connectionId: "conn_1", model: "gpt-4o" },
    });

    expect(res).toEqual({
      code: "return { ok: true };",
      source: "engine",
      isFallback: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0]!;
    const sent = JSON.parse(String((init as RequestInit).body));
    expect(sent.llmConfig).toEqual({ connectionId: "conn_1", model: "gpt-4o" });
    expect(sent.contextType).toBe("transformer");
  });

  it("falls back cleanly and marks isFallback=true when API returns error", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
      text: async () => "boom",
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await generateCodeWithAIResult({
      contextType: "middleware",
      prompt: "Audit call",
    });

    expect(res.isFallback).toBe(true);
    expect(res.source).toBe("client-fallback");
    expect(res.code).toContain("await next()");
  });
});
