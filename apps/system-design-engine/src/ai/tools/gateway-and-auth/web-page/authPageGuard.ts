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

const AUTH_INPUT_VAR_RE = /^(?:use)?(?:email|password|confirmpassword|name|displayname|username|otp|code)$/i;
const AUTH_INPUT_COMPONENT_RE = /^(?:input|textarea|password|form|auth-form|field)$/i;

/**
 * Extracts the raw route/URL string from an `api_call` action step across
 * `route`, `url`, `apiRoute`, or `apiPath` fields.
 */
export function readApiCallStepRoute(step: unknown): string | undefined {
  if (!step || typeof step !== "object") return undefined;
  const rec = step as Record<string, unknown>;
  for (const key of ["route", "url", "apiRoute", "apiPath"] as const) {
    const val = rec[key];
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return undefined;
}

/**
 * Returns true when an `api_call` route is a bare placeholder (`/api`) or a Better Auth
 * built-in auth route (`/api/auth/*`) that should not be invoked via custom `api_call`.
 */
export function isPlaceholderApiCallRoute(route: unknown): boolean {
  if (typeof route !== "string") return false;
  const trimmed = route.trim().toLowerCase();
  if (!trimmed) return false;
  return (
    trimmed === "/api" ||
    trimmed === "/api/" ||
    trimmed === "/api/auth" ||
    trimmed.startsWith("/api/auth/")
  );
}

/**
 * Validates auth page sections for duplicate auth operations and missing input bindings
 * when form hooks/state and non-input UI components are already configured.
 */
export function auditAuthWebPageStructure(
  page: NodeLike | undefined,
): string[] {
  if (!isAuthRoutePage(page) || !page) return [];
  const sections = Array.isArray(page.data?.sections)
    ? (page.data.sections as Array<Record<string, unknown>>)
    : [];
  if (sections.length === 0) return [];

  const pageLabel = String(page.data?.route || page.data?.label || page.id);
  const warnings: string[] = [];

  // 1. Detect duplicate auth submit actions (e.g. both signUpSubmit and signUpEmail)
  const actionsByAuthOp = new Map<string, string[]>();
  for (const sec of sections) {
    const actions = Array.isArray(sec.actions)
      ? (sec.actions as Array<Record<string, unknown>>)
      : [];
    for (const act of actions) {
      const actName = String(act.name || act.id || "action");
      const steps = Array.isArray(act.actionSteps)
        ? (act.actionSteps as Array<Record<string, unknown>>)
        : [];
      for (const st of steps) {
        if (st.type === "auth" && typeof st.authOperation === "string") {
          const op = st.authOperation.trim();
          if (!op || op === "signInSocial") continue;
          const list = actionsByAuthOp.get(op) ?? [];
          if (!list.includes(actName)) list.push(actName);
          actionsByAuthOp.set(op, list);
        }
      }
    }
  }
  for (const [op, actNames] of actionsByAuthOp) {
    if (actNames.length > 1) {
      warnings.push(
        `Auth WebPage "${pageLabel}" (${page.id}) has duplicate \`${op}\` actions (${actNames.join(", ")}); remove the redundant action via \`remove_web_page_action\` so there is one clean submit action.`,
      );
    }
  }

  // 2. Detect auth sections with form hooks/state and UI components (e.g. cards) but 0 input bindings
  for (const sec of sections) {
    const secName = String(sec.name || sec.id || "Main Content");
    const bindings = Array.isArray(sec.componentBindings)
      ? (sec.componentBindings as Array<Record<string, unknown>>)
      : [];
    if (bindings.length === 0) continue;

    const localHooks = Array.isArray(sec.localHooks)
      ? (sec.localHooks as Array<Record<string, unknown>>)
      : [];
    const stateObjects = Array.isArray(sec.stateObjects)
      ? (sec.stateObjects as Array<Record<string, unknown>>)
      : [];
    const authFieldNames = [
      ...localHooks.map((h) => String(h.name || "")),
      ...stateObjects.map((s) => String(s.name || "")),
    ].filter((name) => AUTH_INPUT_VAR_RE.test(name.trim()));

    if (authFieldNames.length === 0) continue;

    const hasInputBinding = bindings.some((cb) =>
      AUTH_INPUT_COMPONENT_RE.test(
        String(cb.componentType || cb.component || "").trim(),
      ),
    );
    if (!hasInputBinding) {
      warnings.push(
        `Auth WebPage "${pageLabel}" (${page.id}) section "${secName}" defines auth form hooks/state (${authFieldNames.join(", ")}) and ${bindings.length} UI component(s) but no \`input\` component bindings; bind \`input\` components to the form fields instead of placeholder cards.`,
      );
    }
  }

  return warnings;
}
