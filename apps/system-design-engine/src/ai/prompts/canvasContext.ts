import type { CanvasContextReference } from "@workspace/types";

export const NEXTJS_BETTER_AUTH_ARCHITECTURE = `NEXT.JS + BETTER AUTH ARCHITECTURE (HOW AUTH WORKS IN DEZIGN2APP):
- Connecting \`AuthNode\` (\`auth\`) -> \`WebAppNode\` (\`auth-out\` -> \`auth-in\`) AUTOMATICALLY generates the complete Better Auth Next.js integration:
  - \`lib/auth.ts\`: Better Auth server instance (database adapter, \`emailAndPassword\`, \`socialProviders\`, plugins, session, RBAC/organization).
  - \`app/api/auth/[...all]/route.ts\`: Catch-all Next.js API route (\`export const { POST, GET } = toNextJsHandler(auth)\`) that handles ALL Better Auth endpoints (\`/api/auth/sign-up/email\`, \`/api/auth/sign-in/email\`, \`/api/auth/sign-out\`, \`/api/auth/callback/*\`, \`/api/auth/get-session\`, \`/api/auth/token\`, \`/api/auth/jwks\`).
  - \`lib/auth-client.ts\`: Browser client (\`createAuthClient\`) exposing \`authClient.signIn\`, \`authClient.signUp\`, \`authClient.signOut\`, \`authClient.useSession\`, \`authClient.getSession\`.
  - \`lib/auth/require-session.ts\`, \`require-role.ts\`, \`require-org-role.ts\`: Server-side \`auth.api.getSession({ headers: await headers() })\` helpers for protected Server Components & routes.
- STRICT AUTH & ROUTE RULES:
  - NEVER create \`WebPageNode\`s for \`/api/*\` routes (such as \`/api/auth/login\`, \`/api/auth/register\`, \`/api/auth/signup\`, \`/api/auth/callback\`, or \`/api/auth/signout\`) — \`WebPageNode\`s are Next.js UI pages (\`page.tsx\`) ONLY (e.g. \`/login\`, \`/register\`).
  - NEVER create custom \`ServiceNode\` endpoints for Better Auth built-in auth flows (\`/api/auth/login\`, \`/api/auth/register\`, \`/api/auth/signup\`, \`/api/auth/signout\`, \`/api/auth/callback\`, \`/api/auth/session\`) — \`/api/auth/[...all]\` handles them automatically. Use \`ServiceNode\` ONLY for domain/business APIs (protected via \`requireAuth: true\` + \`auth_verify\`).
  - For client-side auth actions on \`WebPageNode\`s (login, signup, signout, OAuth, org switch), use declarative \`type: "auth"\` action steps (\`authOperation\`: \`signInEmail\`, \`signUpEmail\`, \`signOut\`, \`signInSocial\`, \`setActiveOrg\`, \`leaveOrg\`, \`getSession\`) which compile to \`authClient.*\` calls — NEVER \`api_call\` to \`/api/auth/*\`. (\`/login\` and \`/register\` pages without custom sections also auto-generate Better Auth \`authClient\` forms.)`;

export const PLATFORM_STACK_CAPABILITIES = `SUPPORTED PLATFORM & TECH STACK (FIXED BY DEZIGN2APP — NEVER OFFER OR ASK ABOUT UNSUPPORTED OPTIONS):
- Target Platform: Web application ONLY (Next.js \`WebAppNode\` + \`WebPageNode\`). Native mobile apps (iOS, Android, React Native, Flutter) and desktop apps are NOT supported.
- Programming Language: TypeScript ONLY (no Python, Go, Java, Ruby, PHP, C#, or Rust).
- Frontend Framework: Next.js ONLY (v16, TypeScript; no standalone React SPA, Vite, Vue, Angular, or Svelte).
- Backend Services: TypeScript ONLY (\`ServiceNode\` using Express.js or standalone Next.js API in TypeScript; no FastAPI/Python, Go, or Firebase BaaS).
- Primary Database: PostgreSQL ONLY (\`DatabaseNode\` with \`dbEngine: "postgres"\`; no MySQL, SQLite, MongoDB, Firebase/Firestore, or DynamoDB). Redis is supported only for optional caching/pub-sub/streams, and Object Storage (S3-compatible) for file/media uploads.
- Authentication: Better Auth (\`AuthNode\`) integrated with Next.js \`WebAppNode\` via \`auth-out\` -> \`auth-in\`.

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
  return `\n\nUSER-REFERENCED TARGET ENTITIES (apply the user's message intent to each reference: edit/extend it in place when the request targets that node or sub-item, wire/integrate with it when referenced as a dependency/destination, or use it as reference context when creating a separate new component; when deleting/removing a [subItem:*], [endpoint], [event], or [identityProvider], NEVER delete its \`parentNodeId\` node — remove ONLY that targeted sub-item inside the parent node):\n${lines.join("\n")}`;
}
