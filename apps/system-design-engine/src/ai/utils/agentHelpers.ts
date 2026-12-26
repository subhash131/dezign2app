const WEB_APP_CONFUSED_LABEL_RE =
  /^(web[-_\s]*app|next\.?js\s*web\s*app|frontend\s*app)$/i;
const WEB_APP_CONFUSED_DESC_RE =
  /(public|private|protected)\s+(and\s+(public|private|protected)\s+)?zones|routing\/security\s+zones|web\s+application\s+with\s+.*zones/i;
const BACKEND_SERVICE_QUALIFIER_RE =
  /\b(api|service|backend|server|bff|microservice|worker|gateway)\b/i;

/**
 * Returns a human-readable reason if `service` node parameters/data look like a
 * Next.js WebApp (`webApp` / WebAppNode) mistakenly modeled as a `ServiceNode`.
 */
export function detectWebAppServiceConfusion(params: {
  label?: string;
  description?: string;
  techStack?: string;
  port?: number | string;
}): string | null {
  const label = (params.label || "").trim();
  const description = (params.description || "").trim();
  const techStack = (params.techStack || "").trim().toLowerCase();
  const portNum = params.port !== undefined && params.port !== "" ? Number(params.port) : NaN;

  if (label && WEB_APP_CONFUSED_LABEL_RE.test(label)) {
    return `Label "${label}" refers to a WebAppNode (\`type: "webApp"\`), not a backend ServiceNode (\`type: "service"\`).`;
  }
  if (description && WEB_APP_CONFUSED_DESC_RE.test(description)) {
    return `Description ("${description}") describes WebApp routing/security zones, which belong on a WebAppNode (\`type: "webApp"\`), not a ServiceNode.`;
  }
  if (
    techStack === "nextjs" &&
    portNum === 3000 &&
    !BACKEND_SERVICE_QUALIFIER_RE.test(label)
  ) {
    return `Next.js on port 3000 ("${label || "untitled"}") is a WebAppNode (\`type: "webApp"\`), whereas backend ServiceNodes start at port 3001+.`;
  }
  return null;
}

function readToolOutputText(output: unknown): string {
  if (typeof output === "string") return output;
  if (output && typeof output === "object") {
    const rec = output as Record<string, unknown>;
    if (typeof rec.content === "string") return rec.content;
    if (
      rec.kwargs &&
      typeof rec.kwargs === "object" &&
      typeof (rec.kwargs as Record<string, unknown>).content === "string"
    ) {
      return (rec.kwargs as Record<string, unknown>).content as string;
    }
  }
  return "";
}

/**
 * Extracts the target LangGraph node ID from a tool execution output when a
 * tool creates or edits a `langgraph` node.
 */
export function extractEditedLangGraphNodeId(
  toolName: string | undefined,
  output: unknown,
): string | null {
  if (
    toolName !== "upsert_langgraph_studio_graph" &&
    toolName !== "upsert_langgraph_agent" &&
    toolName !== "patch_node_data"
  ) {
    return null;
  }

  const rawText = readToolOutputText(output).trim();
  if (!rawText) return null;

  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (parsed.ok === false || typeof parsed.nodeId !== "string" || !parsed.nodeId.trim()) {
      return null;
    }
    if (toolName === "patch_node_data" && parsed.nodeType !== "langgraph") {
      return null;
    }
    return parsed.nodeId.trim();
  } catch {
    return null;
  }
}
