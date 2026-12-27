import { BetterAuthV16NodeData } from "../types";
import { resolveOAuthProviders } from "../providers";
import { resolveRuntimeEnvValue } from "../../../../generators/generateEnvFile";

/**
 * Generates `.env` and `.env.example` file contents for Better Auth.
 * Only populates `BETTER_AUTH_SECRET` from user-configured runtime storage when
 * `includeSecrets` is true (used for `.env`, never `.env.example`).
 */
export function generateEnvExample(
  data: BetterAuthV16NodeData,
  options: { includeSecrets?: boolean } = {},
): string {
  const oauthProviders = resolveOAuthProviders(data);
  const betterAuthSecretValue = options.includeSecrets
    ? resolveRuntimeEnvValue("BETTER_AUTH_SECRET").trim()
    : "";

  let oauthEnvs = "";
  if (oauthProviders.length > 0) {
    oauthEnvs =
      "\n# =====================================================================\n" +
      "# OAuth 2.0 / Social Authentication Provider Keys (AuthProvidersSection.tsx)\n" +
      "# Obtain these Client IDs and Secrets from your Provider Developer Consoles\n" +
      "# =====================================================================\n" +
      oauthProviders
        .map((p) => {
          const providerName = (p.provider || "google").toUpperCase();
          const idKey = p.clientIdEnv || `${providerName}_CLIENT_ID`;
          const secretKey = p.clientSecretEnv || `${providerName}_CLIENT_SECRET`;
          const idVal = options.includeSecrets
            ? resolveRuntimeEnvValue(idKey).trim()
            : `your_${p.provider || "oauth"}_client_id_here`;
          const secretVal = options.includeSecrets
            ? resolveRuntimeEnvValue(secretKey).trim()
            : `your_${p.provider || "oauth"}_client_secret_here`;
          return `# ${p.provider || "OAuth"} Social Provider Credentials\n${idKey}=${idVal}\n${secretKey}=${secretVal}`;
        })
        .join("\n\n");
  }

  const port = data.port || "3001";
  const baseUrl = data.baseUrl || `http://localhost:${port}`;

  const dbAdapter = String(data.dbAdapter || "sqlite-raw").toLowerCase();
  let dbEnvLines = "";
  if (dbAdapter.includes("postgres") || dbAdapter.includes("pg")) {
    const connStr =
      data.connectionString ||
      "postgresql://postgres:postgres@localhost:5432/postgres";
    dbEnvLines = `\n# Centralized Database Connection\nDATABASE_URL=${connStr}\n`;
  } else if (dbAdapter.includes("mysql")) {
    const connStr =
      data.connectionString ||
      "mysql://root:root@localhost:3306/dezign2app";
    dbEnvLines = `\n# Centralized Database Connection\nDATABASE_URL=${connStr}\n`;
  } else {
    dbEnvLines = `\n# Centralized Database Connection (points to packages/db/sqlite.db)\nDATABASE_PATH=../../packages/db/sqlite.db\nDATABASE_URL=../../packages/db/sqlite.db\n`;
  }

  let paymentsEnvs = "";
  if (data.paymentsPlugin) {
    const apiKeyEnv = data.paymentsPlugin.apiKeyEnv || "CREEM_API_KEY";
    const webhookSecretEnv = data.paymentsPlugin.webhookSecretEnv || "CREEM_WEBHOOK_SECRET";
    const resolvedApiKey = options.includeSecrets
      ? resolveRuntimeEnvValue(apiKeyEnv).trim()
      : "creem_test_your_api_key_here";
    const resolvedWebhookSecret = options.includeSecrets
      ? resolveRuntimeEnvValue(webhookSecretEnv).trim()
      : "your_creem_webhook_secret_here";
    const resolvedTestMode =
      (options.includeSecrets ? resolveRuntimeEnvValue("CREEM_TEST_MODE").trim() : "") ||
      "true";
    paymentsEnvs = `\n# Creem Payments\n${apiKeyEnv}=${resolvedApiKey}\n${webhookSecretEnv}=${resolvedWebhookSecret}\nCREEM_TEST_MODE=${resolvedTestMode}\n`;
  }

  return `# =====================================================================
# Better Auth Core Environment Configuration
# =====================================================================

# Server HTTP Port
PORT=${port}

# Secret key used to sign & encrypt cookies, session tokens, JWTs, and CSRF protection
# REQUIRED: Set this to a cryptographically random 32+ character string before starting!
BETTER_AUTH_SECRET=${betterAuthSecretValue}

# Server Base URL — Used by Better Auth to construct OAuth redirect callback URLs
BETTER_AUTH_URL=${baseUrl}

# Public Server URL — Exposed to Next.js browser client for authClient API calls
NEXT_PUBLIC_BETTER_AUTH_URL=${baseUrl}
NEXT_PUBLIC_AUTH_BASE_URL=${baseUrl}
${dbEnvLines}${oauthEnvs}${paymentsEnvs}
`;
}
