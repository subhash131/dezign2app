import { normalizePageRoute, type NodeLike } from "@workspace/canvas";

const AUTH_PAGE_ROUTES = new Set([
  "/login",
  "/auth/login",
  "/signin",
  "/auth/signin",
  "/sign-in",
  "/auth/sign-in",
  "/register",
  "/auth/register",
  "/signup",
  "/auth/signup",
  "/sign-up",
  "/auth/sign-up",
  "/forgot-password",
  "/auth/forgot-password",
  "/reset-password",
  "/auth/reset-password",
]);

const NON_AUTH_CHAT_STATE_RE =
  /^(?:messages|chatmessages|chat_messages|conversations|threads|roommessages|messagelist)$/i;

const NON_AUTH_CHAT_HOOK_RE =
  /^(?:inputtext|messagetext|chatinput|composertext|draftmessage|newmessage)$/i;

const NON_AUTH_CHAT_ACTION_RE =
  /^(?:sendmessage|sendchatmessage|send_message|postmessage|emitmessage|loadmessages|fetchmessages|loadconversations|createconversation)$/i;

const EXPLICIT_AUTH_CHAT_REQUEST_RE =
  /\b(?:on\s+(?:the\s+)?(?:login|auth|signin|sign-in|register|signup)\s+page[\s\S]{0,60}\b(?:chat|message|messages|send\s*message)|(?:chat|message|send\s*message)[\s\S]{0,40}\bon\s+(?:the\s+)?(?:login|auth|signin|sign-in|register|signup)\s+page)\b/i;

/**
 * Returns true when `page` is an authentication page (login, signup, register, password reset).
 */
export function isAuthRoutePage(page: NodeLike | undefined): boolean {
  if (!page || page.type !== "webPage") return false;
  if (page.data?.isAuthPage === true) return true;
  if (page.data?.isLayout === true) return false;
  const rawRoute =
    (typeof page.data?.route === "string" && page.data.route.trim()) ||
    (typeof page.data?.label === "string" && page.data.label.trim()) ||
    "";
  if (!rawRoute || rawRoute.toLowerCase() === "layout") return false;
  const normalized = normalizePageRoute(rawRoute).toLowerCase();
  return AUTH_PAGE_ROUTES.has(normalized);
}

export interface AuthPagePollutionCheckInput {
  page: NodeLike | undefined;
  stateNames?: readonly string[];
  hookNames?: readonly string[];
  actionNames?: readonly string[];
  componentTypes?: readonly string[];
  actionStepTypes?: readonly string[];
  userText?: string;
}

/**
 * Detects non-auth chat/messaging pollution (such as `messages`, `inputText`, `sendMessage`,
 * `componentType: "chat"`, or `websocket_emit`) mistakenly targeted at an auth/login/register page.
 */
export function detectAuthPageDomainPollution(
  input: AuthPagePollutionCheckInput,
): { ok: true } | { ok: false; error: "auth_page_domain_pollution"; message: string } {
  if (!isAuthRoutePage(input.page)) {
    return { ok: true };
  }

  if (input.userText && EXPLICIT_AUTH_CHAT_REQUEST_RE.test(input.userText)) {
    return { ok: true };
  }

  const flagged: string[] = [];
  for (const name of input.stateNames ?? []) {
    if (NON_AUTH_CHAT_STATE_RE.test(name.trim())) {
      flagged.push(`state "${name}"`);
    }
  }
  for (const name of input.hookNames ?? []) {
    if (NON_AUTH_CHAT_HOOK_RE.test(name.trim())) {
      flagged.push(`hook "${name}"`);
    }
  }
  for (const name of input.actionNames ?? []) {
    if (NON_AUTH_CHAT_ACTION_RE.test(name.trim())) {
      flagged.push(`action "${name}"`);
    }
  }
  for (const comp of input.componentTypes ?? []) {
    if (comp.trim().toLowerCase() === "chat") {
      flagged.push(`component "chat"`);
    }
  }
  for (const stepType of input.actionStepTypes ?? []) {
    if (stepType === "websocket_emit" || stepType === "webrtc_emit") {
      flagged.push(`step "${stepType}"`);
    }
  }

  if (flagged.length === 0) {
    return { ok: true };
  }

  const pageLabel = String(
    input.page?.data?.route || input.page?.data?.label || input.page?.id || "/login",
  );
  return {
    ok: false,
    error: "auth_page_domain_pollution",
    message: `Blocked adding non-auth chat/messaging items (${flagged.join(", ")}) to authentication WebPage "${pageLabel}" (${input.page?.id}). Put chat/messaging state, hooks, and actions on the dedicated domain WebPage (e.g. "/chat" or "/"), and keep auth pages limited to auth-only state/actions (\`signInEmail\`, \`signUpEmail\`, \`signInSocial\`, email/password/name fields) or Better Auth's built-in form.`,
  };
}
