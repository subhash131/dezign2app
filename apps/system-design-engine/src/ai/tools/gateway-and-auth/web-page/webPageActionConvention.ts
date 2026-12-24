const VALID_WEBPAGE_TRIGGER_EVENTS = [
  "click",
  "submit",
  "change",
  "input",
  "onMount",
  "unmount",
  "effect",
  "interval",
  "paramChange",
  "visibilityChange",
  "beforeUnload",
  "focus",
  "blur",
  "hover",
  "drag",
  "dblclick",
  "keydown",
  "keyup",
  "mouseenter",
  "mouseleave",
  "navigateToPage",
  "sse",
  "websocket",
  "webrtc",
  "polling",
] as const;

const VALID_TRIGGER_EVENT_SET = new Set<string>(VALID_WEBPAGE_TRIGGER_EVENTS);

const TRIGGER_EVENT_ALIASES: Record<string, string> = {
  onclick: "click",
  "on click": "click",
  onsubmit: "submit",
  "on submit": "submit",
  onchange: "change",
  "on change": "change",
  oninput: "input",
  "on input": "input",
  mount: "onMount",
  onmount: "onMount",
  "on mount": "onMount",
  onunmount: "unmount",
  "on unmount": "unmount",
  oneffect: "effect",
  useeffect: "effect",
  onfocus: "focus",
  onblur: "blur",
  onhover: "hover",
  ondrag: "drag",
  ondblclick: "dblclick",
  ondoubleclick: "dblclick",
  doubleclick: "dblclick",
  onkeydown: "keydown",
  onkeyup: "keyup",
  onmouseenter: "mouseenter",
  onmouseleave: "mouseleave",
  onparamchange: "paramChange",
  onvisibilitychange: "visibilityChange",
  onbeforeunload: "beforeUnload",
};

const INPUT_CONTROL_COMPONENT_RE =
  /^(?:input|textarea|select|checkbox|switch|radio|slider)$/i;

const BUTTON_COMPONENT_RE = /^(?:button|btn|link)$/i;

const FIELD_VALUE_PROP_PATHS = new Set(["value", "checked", "files", "selected"]);

const NON_CHANGE_SIDE_EFFECT_STEP_TYPES = new Set([
  "api_call",
  "auth",
  "navigation",
  "websocket_emit",
  "webrtc_emit",
  "storage_put",
]);

const CHANGE_ACTION_NAME_RE =
  /^(?:on?change|handle.*change|.*change|on?input|handle.*input|update[A-Z_]|set[A-Z_])/i;

const BUILTIN_AUTH_ACTION_NAMES = new Set([
  "signinwithemail",
  "signupwithemail",
  "signout",
  "signinsocial",
  "setactiveorg",
  "leaveorg",
  "setactiveorganization",
  "leaveorganization",
  "getsession",
]);

/**
 * Canonical WebPage action naming convention shared across agent prompts and schemas.
 */
export const WEBPAGE_ACTION_NAMING_CONVENTION = `**ACTION NAMING CONVENTION (STRICT — consistent camelCase across ALL pages & sections)**:
   - \`change\` / \`input\` (form fields, selects, switches, checkboxes, local \`useState\` / store value updates): \`handle<Field>Change\` (or \`handle<Field>Input\` for \`input\`) — e.g. \`handleNameChange\`, \`handleEmailChange\`, \`handlePasswordChange\`, \`handleSearchChange\`.
   - \`submit\` (form submissions): \`handleSubmit\` (single form in section) or \`handle<Form>Submit\` (multiple forms in section, e.g. \`handleLoginSubmit\`, \`handleSignupSubmit\`).
   - \`click\` (buttons, toggles, item actions): \`handle<Target>Click\` (e.g. \`handleDeleteClick\`, \`handleSaveClick\`, \`handleToggleClick\`, \`handleSendClick\`). For Better Auth buttons/forms you may also use canonical \`signInWithEmail\` / \`signUpWithEmail\` / \`signOut\` / \`signInSocial\` or \`handleLoginSubmit\` / \`handleSignupSubmit\` / \`handleSignOutClick\`.
   - \`onMount\` / \`unmount\`: \`handleMount\` (or \`load<Resource>\` / \`handle<Resource>Mount\`), \`handleUnmount\`.
   - \`effect\` / \`interval\` / \`paramChange\`: \`handle<Target>Effect\`, \`handle<Resource>Interval\`, \`handle<Param>ParamChange\`.
   - \`keydown\` / \`keyup\` / \`focus\` / \`blur\` / \`navigateToPage\`: \`handle<Target>KeyDown\`, \`handle<Target>KeyUp\`, \`handle<Field>Focus\`, \`handle<Field>Blur\`, \`handle<Target>Navigate\`.
   - NEVER invent inconsistent names like \`onChangeEmail\`, \`updateEmail\`, \`emailInput\`, \`changeName\`, or \`submitForm\`.`;

/**
 * Normalizes trigger event aliases (e.g. `"onChange"` -> `"change"`, `"onClick"` -> `"click"`)
 * into canonical `UIEventItem.event` values.
 */
export function normalizeWebPageActionTriggerEvent(
  rawEvent: string | undefined,
): string | undefined {
  if (!rawEvent) return undefined;
  const trimmed = rawEvent.trim();
  if (!trimmed) return undefined;
  if (VALID_TRIGGER_EVENT_SET.has(trimmed)) return trimmed;
  const lower = trimmed.toLowerCase();
  for (const valid of VALID_WEBPAGE_TRIGGER_EVENTS) {
    if (valid.toLowerCase() === lower) return valid;
  }
  return TRIGGER_EVENT_ALIASES[lower];
}

function isEventTargetFieldValueSource(source: unknown, isButton: boolean): boolean {
  if (!source || typeof source !== "object" || Array.isArray(source)) return false;
  const rec = source as Record<string, unknown>;
  if (rec.kind === "user_input") return true;
  if (rec.kind !== "event_target") return false;
  const propPath =
    typeof rec.propPath === "string" ? rec.propPath.trim().toLowerCase() : "";
  if (FIELD_VALUE_PROP_PATHS.has(propPath)) return true;
  return !propPath && !isButton;
}

/**
 * Returns true when an action updates a `useState` hook or state store field from a
 * form control's value/checked state (or is bound to an input/select/checkbox/switch),
 * meaning its trigger event must be `"change"` (or `"input"`) rather than `"click"`.
 */
export function isFieldValueUpdateAction(params: {
  actionName?: string;
  componentTypes?: readonly string[];
  actionSteps?: ReadonlyArray<Record<string, unknown>>;
  hasHookOrStateIntent?: boolean;
}): boolean {
  const { actionName = "", componentTypes = [], actionSteps = [], hasHookOrStateIntent } = params;
  const normalizedCompTypes = componentTypes
    .map((c) => c.trim())
    .filter(Boolean);
  const hasInputControl = normalizedCompTypes.some((c) =>
    INPUT_CONTROL_COMPONENT_RE.test(c),
  );
  const hasOnlyButtonControl =
    normalizedCompTypes.length > 0 &&
    normalizedCompTypes.every((c) => BUTTON_COMPONENT_RE.test(c));

  if (hasInputControl) {
    return true;
  }

  const hasNonChangeSideEffect = actionSteps.some((st) =>
    NON_CHANGE_SIDE_EFFECT_STEP_TYPES.has(String(st.type || "")),
  );

  for (const st of actionSteps) {
    const stepType = String(st.type || "");
    if (stepType === "hook_call") {
      const mode = String(st.hookCallMode || "");
      const isSetterOrDispatch =
        mode === "setter" ||
        mode === "dispatch" ||
        (!mode && (Boolean(st.hookSetterName) || Boolean(st.hookName)));
      if (!isSetterOrDispatch) continue;
      if (isEventTargetFieldValueSource(st.hookValueSource, hasOnlyButtonControl)) {
        return true;
      }
      if (
        !hasOnlyButtonControl &&
        !hasNonChangeSideEffect &&
        st.hookValueSource === undefined &&
        CHANGE_ACTION_NAME_RE.test(actionName.trim())
      ) {
        return true;
      }
    } else if (stepType === "state_mutation") {
      const updateType = String(st.stateUpdateType || "set").toLowerCase();
      if (updateType === "toggle" || updateType === "increment" || updateType === "decrement" || updateType === "reset") {
        continue;
      }
      if (isEventTargetFieldValueSource(st.stateValueSource, hasOnlyButtonControl)) {
        return true;
      }
      if (
        !hasOnlyButtonControl &&
        !hasNonChangeSideEffect &&
        st.stateValueSource === undefined &&
        CHANGE_ACTION_NAME_RE.test(actionName.trim())
      ) {
        return true;
      }
    }
  }

  if (
    !hasOnlyButtonControl &&
    !hasNonChangeSideEffect &&
    (hasHookOrStateIntent ||
      actionSteps.some((st) => st.type === "hook_call" || st.type === "state_mutation")) &&
    CHANGE_ACTION_NAME_RE.test(actionName.trim())
  ) {
    return true;
  }

  return false;
}

/**
 * Resolves the canonical WebPage action trigger event, preventing `useState` / store
 * field-value updates from mistakenly defaulting to or being saved as `"click"`.
 */
export function resolveWebPageActionTriggerEvent(params: {
  rawEvent?: string;
  prevEvent?: string;
  actionName?: string;
  componentTypes?: readonly string[];
  actionSteps?: ReadonlyArray<Record<string, unknown>>;
  hasHookOrStateIntent?: boolean;
  authOperation?: string;
}): string {
  const normalizedExplicit = normalizeWebPageActionTriggerEvent(params.rawEvent);
  const normalizedPrev = normalizeWebPageActionTriggerEvent(params.prevEvent);
  const candidate = normalizedExplicit ?? normalizedPrev;

  if (candidate === "change" || candidate === "input") {
    return candidate;
  }

  if (
    (candidate === undefined || candidate === "click") &&
    isFieldValueUpdateAction({
      actionName: params.actionName,
      componentTypes: params.componentTypes,
      actionSteps: params.actionSteps,
      hasHookOrStateIntent: params.hasHookOrStateIntent,
    })
  ) {
    return "change";
  }

  if (candidate) {
    return candidate;
  }

  if (params.authOperation && /signInWithEmail|signUpWithEmail/i.test(params.authOperation)) {
    return "submit";
  }

  return "click";
}

/**
 * Checks whether an action name follows the enforced `handle<Subject><Trigger>` convention
 * for its trigger event (allowing Better Auth built-ins and `load*` on `onMount`).
 */
export function isCanonicalWebPageActionName(
  actionName: string | undefined,
  event: string | undefined,
  options?: { hasAuthStep?: boolean },
): boolean {
  const trimmed = (actionName || "").trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (options?.hasAuthStep && BUILTIN_AUTH_ACTION_NAMES.has(lower)) {
    return true;
  }
  const normalizedEvent = normalizeWebPageActionTriggerEvent(event) || "click";
  if (normalizedEvent === "change") {
    return /^handle[A-Z][A-Za-z0-9]*Change$/.test(trimmed);
  }
  if (normalizedEvent === "input") {
    return /^handle[A-Z][A-Za-z0-9]*(?:Input|Change)$/.test(trimmed);
  }
  if (normalizedEvent === "submit") {
    return /^handle(?:[A-Z][A-Za-z0-9]*)?Submit$/.test(trimmed);
  }
  if (normalizedEvent === "onMount") {
    return /^handle(?:[A-Z][A-Za-z0-9]*)?Mount$|^load[A-Z][A-Za-z0-9]*$|^fetch[A-Z][A-Za-z0-9]*$/.test(
      trimmed,
    );
  }
  if (normalizedEvent === "unmount") {
    return /^handle(?:[A-Z][A-Za-z0-9]*)?Unmount$/.test(trimmed);
  }
  if (normalizedEvent === "effect") {
    return /^handle[A-Z][A-Za-z0-9]*Effect$/.test(trimmed);
  }
  if (normalizedEvent === "interval") {
    return /^handle[A-Z][A-Za-z0-9]*(?:Interval|Poll)$/.test(trimmed);
  }
  if (normalizedEvent === "paramChange") {
    return /^handle[A-Z][A-Za-z0-9]*ParamChange$/.test(trimmed);
  }
  if (normalizedEvent === "keydown") {
    return /^handle[A-Z][A-Za-z0-9]*KeyDown$/.test(trimmed);
  }
  if (normalizedEvent === "keyup") {
    return /^handle[A-Z][A-Za-z0-9]*KeyUp$/.test(trimmed);
  }
  if (normalizedEvent === "focus") {
    return /^handle[A-Z][A-Za-z0-9]*Focus$/.test(trimmed);
  }
  if (normalizedEvent === "blur") {
    return /^handle[A-Z][A-Za-z0-9]*Blur$/.test(trimmed);
  }
  if (normalizedEvent === "navigateToPage") {
    return /^handle[A-Z][A-Za-z0-9]*Navigate$/.test(trimmed);
  }
  return /^handle[A-Z][A-Za-z0-9]*$/.test(trimmed);
}

/**
 * Audits a WebPage section's actions for trigger mismatches (e.g., `event: "click"` on
 * `useState` / store field-value updates) and optional naming convention violations.
 */
export function auditSectionActionTriggersAndNaming(params: {
  pageLabel: string;
  pageId: string;
  sectionName: string;
  actions: ReadonlyArray<object>;
  componentBindings: ReadonlyArray<object>;
  checkNamingConvention?: boolean;
}): string[] {
  const {
    pageLabel,
    pageId,
    sectionName,
    actions,
    componentBindings,
    checkNamingConvention = false,
  } = params;
  const issues: string[] = [];
  const bindingRecords = componentBindings as ReadonlyArray<Record<string, unknown>>;

  for (const rawAct of actions) {
    const act = rawAct as Record<string, unknown>;
    const actId = String(act.id || "");
    const actName = String(act.name || "");
    const rawEvent = typeof act.event === "string" ? act.event : undefined;
    const normalizedEvent = normalizeWebPageActionTriggerEvent(rawEvent) || rawEvent;
    const steps = Array.isArray(act.actionSteps)
      ? (act.actionSteps as Array<Record<string, unknown>>)
      : [];

    const boundCompTypes = bindingRecords
      .filter(
        (cb) =>
          (actId && cb.actionId === actId) ||
          (actName &&
            typeof cb.actionName === "string" &&
            cb.actionName.trim().toLowerCase() === actName.trim().toLowerCase()),
      )
      .map((cb) => String(cb.componentType || cb.component || ""));

    const isMissingOrClick = !normalizedEvent || normalizedEvent === "click";
    if (
      isMissingOrClick &&
      (isFieldValueUpdateAction({
        actionName: actName,
        componentTypes: boundCompTypes,
        actionSteps: steps,
      }) ||
        (CHANGE_ACTION_NAME_RE.test(actName.trim()) &&
          steps.some((st) => st.type === "api_call")))
    ) {
      const hasApiCall = steps.some((st) => st.type === "api_call");
      issues.push(
        `WebPage "${pageLabel}" (${pageId}) section "${sectionName}" action "${actName}" updates a field/state value (or input control) but has event="${rawEvent || "click"}"; reconfigure it in \`actionsAndEvents\` with event="change"${hasApiCall ? " and a `hook_call` (local hook) or `state_mutation` (Zustand store) step instead of `api_call`" : ""}.`,
      );
      continue;
    }

    if (checkNamingConvention && actName) {
      const hasAuthStep = steps.some((st) => st.type === "auth");
      if (!isCanonicalWebPageActionName(actName, normalizedEvent, { hasAuthStep })) {
        issues.push(
          `WebPage "${pageLabel}" (${pageId}) section "${sectionName}" action "${actName}" (event="${normalizedEvent || "click"}") does not follow the camelCase \`handle<Subject><Event>\` naming convention (e.g. \`handleNameChange\` for \`change\`, \`handleSubmit\` for \`submit\`, \`handle<Target>Click\` for \`click\`); rename it via \`rename_web_page_action\`.`,
        );
      }
    }
  }

  return issues;
}
