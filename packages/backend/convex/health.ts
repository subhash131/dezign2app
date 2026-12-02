import { query } from "./_generated/server";

/**
 * Simple health-check query used to verify Convex deployments.
 */
export const ping = query({
  args: {},
  handler: async () => {
    return {
      ok: true,
      timestamp: Date.now(),
    };
  },
});
