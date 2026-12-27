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
    message: `Blocked adding non-auth chat/messaging items (${flagged.join(", ")}) to authentication WebPage "${pageLabel}" (${input.page?.id}). Put chat/messaging state, hooks, and actions on the dedicated domain WebPage (e.g. "/chat" or "/"), and keep auth pages limited to auth-only state/actions (\`signInWithEmail\`, \`signUpWithEmail\`, \`signInSocial\`, email/password/name fields) or Better Auth's built-in form.`,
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

const VALID_TRIGGER_EVENT_RE =
  /^(?:click|submit|change|input|onMount|unmount|effect|interval|paramChange|visibilityChange|beforeUnload|focus|blur|hover|drag|dblclick|keydown|keyup|mouseenter|mouseleave|navigateToPage|sse|websocket|webrtc|polling)$/i;

const KNOWN_FORM_CONTROL_COMPONENT_RE =
  /^(?:input|input-group(?:-(?:input|textarea|addon|button|text))?|input-otp(?:-(?:group|slot|separator))?|textarea|password|select|checkbox|switch|radio|button|submit|form|card(?:-(?:header|title|description|action|content|footer))?|field|label|alert(?:-(?:title|description|action))?|badge|link|separator|text|heading|avatar|icon|image|spinner|skeleton|progress|kbd|empty|div|tabs(?:-(?:list|trigger|content))?|dialog|modal|drawer|toast)$/i;

/**
 * Validates auth page sections for duplicate auth operations, incomplete `auth` steps
 * (missing email/password sources, success redirect, or error handling), missing local
 * state/hooks, missing `input` bindings, and malformed component bindings.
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

  // 1. Detect duplicate auth submit actions (e.g. both signUpSubmit and signUpWithEmail)
  // and incomplete signInWithEmail / signUpWithEmail auth steps.
  const actionsByAuthOp = new Map<string, string[]>();
  let hasEmailPasswordAuthOp = false;
  for (const sec of sections) {
    const secName = String(sec.name || sec.id || "Main Content");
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
          const rawOp = st.authOperation.trim();
          const op =
            rawOp === "signInEmail"
              ? "signInWithEmail"
              : rawOp === "signUpEmail"
                ? "signUpWithEmail"
                : rawOp;
          if (!op || op === "signInSocial") continue;
          const list = actionsByAuthOp.get(op) ?? [];
          if (!list.includes(actName)) list.push(actName);
          actionsByAuthOp.set(op, list);

          if (op === "signInWithEmail" || op === "signUpWithEmail") {
            hasEmailPasswordAuthOp = true;
            const missingStepParts: string[] = [];
            if (!st.authEmailSource) missingStepParts.push("email field binding (`authEmailSource`)");
            if (!st.authPasswordSource) missingStepParts.push("password field binding (`authPasswordSource`)");
            if (op === "signUpWithEmail" && !st.authNameSource) {
              missingStepParts.push("name field binding (`authNameSource`)");
            }
            const successSteps = Array.isArray(st.onSuccessSteps) ? st.onSuccessSteps : [];
            if (successSteps.length === 0 && !st.authCallbackUrl) {
              missingStepParts.push("success redirect (`onSuccessSteps` navigation or `authCallbackUrl`)");
            }
            const errorSteps = Array.isArray(st.onErrorSteps) ? st.onErrorSteps : [];
            if (errorSteps.length === 0) {
              missingStepParts.push("error handling (`onErrorSteps` notification/error state)");
            }
            if (missingStepParts.length > 0) {
              warnings.push(
                `Auth WebPage "${pageLabel}" (${page.id}) section "${secName}" action "${actName}" (${op}) is incomplete — missing: ${missingStepParts.join(", ")}.`,
              );
            }

            const authSourceChecks: Array<{ key: string; defaultVar: string; val: unknown }> = [
              { key: "authEmailSource", defaultVar: "email", val: st.authEmailSource },
              { key: "authPasswordSource", defaultVar: "password", val: st.authPasswordSource },
              ...(op === "signUpWithEmail"
                ? [{ key: "authNameSource", defaultVar: "name", val: st.authNameSource }]
                : []),
            ];
            for (const chk of authSourceChecks) {
              if (!chk.val || typeof chk.val !== "object" || Array.isArray(chk.val)) continue;
              const src = chk.val as Record<string, unknown>;
              if (src.kind === "event_target") {
                const prop = String(src.propPath || "").trim();
                if (!prop.startsWith("formData.")) {
                  const ref = String(src.targetRef || "currentTarget");
                  warnings.push(
                    `Auth WebPage "${pageLabel}" (${page.id}) section "${secName}" action "${actName}" (${op}) maps \`${chk.key}\` to \`event_target\` (\`e.${ref}.${prop || "value"}\`); bind it to form state/hook via \`{ kind: "state_var", stateKey: "${chk.defaultVar}", sourceType: "local" }\` (or store state).`,
                  );
                }
              }
            }
          }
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

  // 2. Detect auth sections missing local state/hooks, missing input bindings, or malformed bindings
  for (const sec of sections) {
    const secName = String(sec.name || sec.id || "Main Content");
    const bindings = Array.isArray(sec.componentBindings)
      ? (sec.componentBindings as Array<Record<string, unknown>>)
      : [];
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

    if (hasEmailPasswordAuthOp && authFieldNames.length === 0) {
      warnings.push(
        `Auth WebPage "${pageLabel}" (${page.id}) section "${secName}" has no local hooks/state for form inputs (e.g. \`email\`, \`password\` via \`section.localHooks[]\`).`,
      );
    }

    if (bindings.length === 0) continue;

    const hasInputBinding = bindings.some((cb) =>
      AUTH_INPUT_COMPONENT_RE.test(
        String(cb.componentType || cb.component || "").trim(),
      ),
    );
    if (!hasInputBinding && (authFieldNames.length > 0 || hasEmailPasswordAuthOp)) {
      warnings.push(
        `Auth WebPage "${pageLabel}" (${page.id}) section "${secName}" defines ${bindings.length} UI component(s) but no \`input\` component bindings for email/password fields; bind real \`input\` components (and a submit \`button\`) instead of placeholder components.`,
      );
    }

    for (const cb of bindings) {
      const compName = String(cb.name || cb.label || cb.id || "component");
      const rawType = String(cb.componentType || cb.component || "").trim().toLowerCase();
      const rawTrigger = String(cb.triggerEvent || "").trim();
      const isActionBound = Boolean(cb.actionId || cb.actionName);

      if (rawType && !KNOWN_FORM_CONTROL_COMPONENT_RE.test(rawType)) {
        warnings.push(
          `Auth WebPage "${pageLabel}" (${page.id}) section "${secName}" component "${compName}" uses unrecognized componentType "${rawType}" instead of standard controls (\`input\`, \`button\`, \`card\`, etc.).`,
        );
      }
      if (rawTrigger && rawTrigger !== "always" && !VALID_TRIGGER_EVENT_RE.test(rawTrigger)) {
        warnings.push(
          `Auth WebPage "${pageLabel}" (${page.id}) section "${secName}" component "${compName}" has invalid triggerEvent "${rawTrigger}".`,
        );
      }
      if (rawType === "signinform" && !isActionBound) {
        warnings.push(
          `Auth WebPage "${pageLabel}" (${page.id}) section "${secName}" component "${compName}" is not wired to any submit action (\`actionName\`/\`actionId\`).`,
        );
      }
      const pm =
        cb.propMappings && typeof cb.propMappings === "object" && !Array.isArray(cb.propMappings)
          ? (cb.propMappings as Record<string, unknown>)
          : undefined;
      const valBinding = typeof pm?.valueBinding === "string" ? pm.valueBinding.trim() : "";
      if (/^(?:hook|st)-[a-f0-9-]{8,}$/i.test(valBinding)) {
        warnings.push(
          `Auth WebPage "${pageLabel}" (${page.id}) section "${secName}" component "${compName}" binds raw UUID "${valBinding}" in \`propMappings.valueBinding\` instead of the hook/state variable name (e.g. "email", "password").`,
        );
      }
    }
  }

  return warnings;
}
