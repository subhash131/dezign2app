import type { CanvasContextReference } from "@workspace/types";

export const NEXTJS_BETTER_AUTH_ARCHITECTURE = `NEXT.JS + BETTER AUTH:
- \`AuthNode\` -> \`WebAppNode\` (\`auth-out\` -> \`auth-in\`) auto-generates \`lib/auth.ts\`, \`app/api/auth/[...all]/route.ts\` (\`toNextJsHandler(auth)\`), \`lib/auth-client.ts\`, and server \`auth.api.getSession\` guards.
- NEVER create \`WebPageNode\`s for \`/api/*\` or custom \`ServiceNode\` endpoints for \`/api/auth/login|register|signup|signout|callback|session\`; use \`ServiceNode\` only for domain APIs (\`requireAuth: true\` + \`auth_verify\`).
- For client auth actions on \`WebPageNode\`s, use \`type: "auth"\` (\`signInWithEmail\`, \`signUpWithEmail\`, \`signOut\`, \`signInSocial\`, \`setActiveOrg\`, \`leaveOrg\`, \`getSession\`), NEVER \`api_call\` to \`/api/auth/*\`.`;

export const PLATFORM_STACK_CAPABILITIES_COMPACT = `FIXED STACK: Web-only Next.js v16 (\`WebAppNode\`/\`WebPageNode\`, TypeScript) + TypeScript \`ServiceNode\` (Express/Next API) + PostgreSQL (\`DatabaseNode\` \`dbEngine: "postgres"\`, optional Redis/S3) + Better Auth (\`AuthNode\`). No mobile/desktop, Python/Go/Rust, or Mongo/MySQL/Firebase.`;

export const PLATFORM_STACK_CAPABILITIES = `SUPPORTED PLATFORM & TECH STACK (FIXED — NEVER ASK ABOUT UNSUPPORTED OPTIONS):
- Web application ONLY (Next.js v16 \`WebAppNode\` + \`WebPageNode\`; no mobile/desktop).
- Next.js ONLY (v16, TypeScript; no standalone React/Vite/Vue/Angular/Svelte).
- TypeScript ONLY (\`ServiceNode\` Express/Next API; no Python/Go/Java/Ruby/PHP/Rust).
- Primary Database: PostgreSQL ONLY (\`DatabaseNode\` \`dbEngine: "postgres"\`, optional Redis/S3; no MySQL/SQLite/MongoDB/Firebase/DynamoDB).
- Authentication: Better Auth (\`AuthNode\`) wired to \`WebAppNode\` (\`auth-out\` -> \`auth-in\`).

${NEXTJS_BETTER_AUTH_ARCHITECTURE}`;

/**
 * Returns true when `canvasStateContext` describes at least one existing node
 * on the live canvas rather than an empty-canvas placeholder.
 */
export function hasLiveCanvasState(canvasStateContext?: string): boolean {
  const trimmed = canvasStateContext?.trim();
  if (!trimmed) return false;
  return !/canvas is (?:currently )?empty|\(0 nodes,\s*0 edges\)|no backend nodes/i.test(
    trimmed,
  );
}

/**
 * Formats a bounded prompt section describing the live canvas when present.
 */
export function formatLiveCanvasBlock(
  canvasStateContext: string | undefined,
  heading: string,
  maxChars = 4000,
): string {
  if (!hasLiveCanvasState(canvasStateContext)) return "";
  const trimmed = canvasStateContext!.trim();
  const body =
    trimmed.length > maxChars ? `${trimmed.slice(0, maxChars)}\n...` : trimmed;
  return `\n\n${heading}:\n${body}`;
}

/**
 * Formats user-selected @-mentioned entities with exact IDs and names so the model
 * targets those entities directly without guessing or searching the whole canvas.
 */
export function formatReferencedEntitiesBlock(
  references: readonly CanvasContextReference[] | undefined,
): string {
  if (!references || references.length === 0) return "";
  const lines = references.map((ref) => {
    switch (ref.kind) {
      case "node":
        return `- [node] "${ref.name}" (id="${ref.id}", nodeType="${ref.nodeType}")`;
      case "endpoint":
        return `- [endpoint] "${ref.name}" (id="${ref.id}", parentNodeId="${ref.parentNodeId}", parentNodeName="${ref.parentNodeName}")`;
      case "event":
        return `- [event] "${ref.name}" (id="${ref.id}", parentNodeId="${ref.parentNodeId}", parentNodeName="${ref.parentNodeName}"${ref.variant ? `, variant="${ref.variant}"` : ""})`;
      case "testCase":
        return `- [testCase] "${ref.name}" (id="${ref.id}"${ref.targetNodeId ? `, targetNodeId="${ref.targetNodeId}"` : ""})`;
      case "identityProvider":
        return `- [identityProvider] "${ref.name}" (id="${ref.id}", parentNodeId="${ref.parentNodeId}", parentNodeName="${ref.parentNodeName}")`;
      case "subItem":
        return `- [subItem:${ref.subKind}] "${ref.path}" (id="${ref.id}", name="${ref.name}", parentNodeId="${ref.parentNodeId}", parentNodeName="${ref.parentNodeName}"${ref.ancestorIds?.length ? `, ancestorIds=${JSON.stringify(ref.ancestorIds)}` : ""})`;
    }
  });
  return `\n\nUSER-REFERENCED TARGET ENTITIES (apply the user's message intent to each reference: edit/extend it in place when the request targets that node or sub-item, wire/integrate with it when referenced as a dependency/destination, or use it as reference context when creating a separate new component; for [subItem:*], NEVER pass the sub-item \`id\` (e.g. \`sec-*\`, \`act-*\`, \`comp-*\`) as \`nodeId\` to \`patch_node_data\` or \`webPageNodeId\` — ALWAYS pass \`parentNodeId\` as \`webPageNodeId\`/\`nodeId\` and the sub-item \`id\` as \`sectionId\`/\`actionId\`/\`componentId\`; when deleting/removing a [subItem:*], [endpoint], [event], or [identityProvider], NEVER delete its \`parentNodeId\` node — remove ONLY that targeted sub-item inside the parent node):\n${lines.join("\n")}`;
}
