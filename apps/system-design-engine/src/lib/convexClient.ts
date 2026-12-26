import { ConvexHttpClient } from "convex/browser";
import { getFunctionName } from "convex/server";
import { api } from "@workspace/backend/_generated/api";

export function isApiKeyToken(token?: string): boolean {
  return Boolean(
    token && (token.startsWith("sk_live_") || token.startsWith("sk_test_")),
  );
}

/**
 * Creates a ConvexHttpClient configured for either a Better Auth JWT
 * or an MCP API key (`sk_live_` / `sk_test_`), routing API-key queries
 * and mutations through Convex's `api_keys:runMcpQuery` / `runMcpMutation`.
 */
export function createAuthenticatedConvexClient(
  convexUrl: string,
  token?: string,
): ConvexHttpClient {
  const client = new ConvexHttpClient(convexUrl);
  if (!token) {
    return client;
  }

  if (isApiKeyToken(token)) {
    const origQuery = client.query.bind(client);
    const origMutation = client.mutation.bind(client);

    client.query = ((
      fnRef: Parameters<ConvexHttpClient["query"]>[0],
      ...args: unknown[]
    ) => {
      const fnName = getFunctionName(fnRef);
      if (
        fnName === "api_keys:validate" ||
        fnName === "api_keys:runMcpQuery" ||
        fnName === "canvas:getBackendElementsByApiKey"
      ) {
        return origQuery(fnRef, ...(args as [never]));
      }
      const fnArgs =
        args[0] && typeof args[0] === "object" && !Array.isArray(args[0])
          ? args[0]
          : {};
      return origQuery(api.api_keys.runMcpQuery, {
        apiKey: token,
        path: fnName,
        args: fnArgs,
      });
    }) as ConvexHttpClient["query"];

    client.mutation = ((
      fnRef: Parameters<ConvexHttpClient["mutation"]>[0],
      ...args: unknown[]
    ) => {
      const fnName = getFunctionName(fnRef);
      if (fnName === "api_keys:runMcpMutation") {
        return origMutation(fnRef, ...(args as [never]));
      }
      const fnArgs =
        args[0] && typeof args[0] === "object" && !Array.isArray(args[0])
          ? args[0]
          : {};
      return origMutation(api.api_keys.runMcpMutation, {
        apiKey: token,
        path: fnName,
        args: fnArgs,
      });
    }) as ConvexHttpClient["mutation"];

    return client;
  }

  if (token.includes(".")) {
    client.setAuth(token);
  }
  return client;
}
