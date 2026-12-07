import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  decryptAiApiKey,
  encryptAiApiKey,
  maskApiKeyHint,
} from "../connections";

describe("ai/connections vault crypto", () => {
  const prevAiSecret = process.env.AI_SECRETS_MASTER_KEY;
  const prevWorkflowSecret = process.env.WORKFLOW_SECRETS_MASTER_KEY;
  const prevAuthSecret = process.env.BETTER_AUTH_SECRET;

  beforeEach(() => {
    process.env.AI_SECRETS_MASTER_KEY = "test-master-secret-for-vitest-32bytes";
  });

  afterEach(() => {
    if (prevAiSecret === undefined) delete process.env.AI_SECRETS_MASTER_KEY;
    else process.env.AI_SECRETS_MASTER_KEY = prevAiSecret;

    if (prevWorkflowSecret === undefined) delete process.env.WORKFLOW_SECRETS_MASTER_KEY;
    else process.env.WORKFLOW_SECRETS_MASTER_KEY = prevWorkflowSecret;

    if (prevAuthSecret === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = prevAuthSecret;
  });

  it("encrypts and decrypts API keys with AES-256-GCM", async () => {
    const rawKey = "gsk_example_secret_key_1234567890";
    const encrypted = await encryptAiApiKey(rawKey);

    expect(encrypted).not.toContain(rawKey);
    expect(encrypted.length).toBeGreaterThan(20);

    const decrypted = await decryptAiApiKey(encrypted);
    expect(decrypted).toBe(rawKey);
  });

  it("masks API keys safely for UI hints", () => {
    expect(maskApiKeyHint("gsk_abcdef123456")).toBe("gsk_••••3456");
    expect(maskApiKeyHint("short")).toBe("••••••••");
    expect(maskApiKeyHint("")).toBe("");
  });
});
