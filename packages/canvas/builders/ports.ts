import { NodeLike } from "./types";

/**
 * Finds the next free localhost TCP port for a `webApp` (starting 3000) or
 * `service` (starting 3001) across existing canvas nodes.
 */
export function allocateNextPort(
  existingNodes: readonly NodeLike[],
  nodeType: "webApp" | "service",
  preferredPort?: number | string,
): string {
  const usedPorts = new Set<number>();
  for (const n of existingNodes) {
    const raw =
      n.data?.port ??
      (n.data?.server as { port?: string | number } | undefined)?.port ??
      (n.data?.serverConfig as { port?: string | number } | undefined)?.port;
    const parsed = raw !== undefined ? Number(raw) : NaN;
    if (Number.isFinite(parsed) && parsed > 0) {
      usedPorts.add(parsed);
    }
  }

  if (preferredPort !== undefined) {
    const pref = Number(preferredPort);
    if (Number.isFinite(pref) && pref > 0 && !usedPorts.has(pref)) {
      return String(pref);
    }
  }

  let candidate = nodeType === "webApp" ? 3000 : 3001;
  while (usedPorts.has(candidate)) {
    candidate += 1;
  }
  return String(candidate);
}
