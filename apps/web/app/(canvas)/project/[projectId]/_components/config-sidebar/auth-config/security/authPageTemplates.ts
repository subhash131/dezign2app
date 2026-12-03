import {
  ComponentElementBinding,
  FrontendActionStepDraft,
  GlobalStoreAction,
  GlobalStoreField,
  OAuthProviderConfig,
  PageSection,
  PageStateObject,
  PageUnmountCleanupConfig,
  RedirectsConfig,
  SectionComponentBinding,
  UIEventItem,
} from "@workspace/canvas";
import type { BackendNodeData } from "@/types/canvas";
import { resolveOAuthProviders } from "@/lib/compiler/auth/better-auth/v1.6/providers";
import type { BetterAuthV16NodeData } from "@/lib/compiler/auth/better-auth/v1.6/types";

export type AuthTemplateNodeData =
  | Partial<BetterAuthV16NodeData>
  | Partial<BackendNodeData>
  | {
      redirects?: RedirectsConfig;
      providers?: {
        emailPassword?: { enabled?: boolean };
        socialEnabled?: boolean;
        oauthEnabled?: boolean;
        oauth?: OAuthProviderConfig[];
      };
    };

export interface AuthTemplateStateStore {
  id: string;
  label: string;
  storeName: string;
  description: string;
  fields: GlobalStoreField[];
  actions: GlobalStoreAction[];
}

export interface AuthPageTemplateResult {
  pageLabel: string;
  description: string;
  isAuthPage?: boolean;
  sections: PageSection[];
  stateStore?: AuthTemplateStateStore;
  unmountCleanup?: PageUnmountCleanupConfig;
}

const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  github: "GitHub",
  google: "Google",
  discord: "Discord",
  apple: "Apple",
  twitter: "Twitter",
  microsoft: "Microsoft",
};

function createUniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function toPascalWord(str: string): string {
  return str
    .trim()
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join("");
}

function buildSocialAuthItems(
  oauthList: OAuthProviderConfig[],
  callbackUrl: string,
  suffix: string,
): { actions: UIEventItem[]; componentBindings: SectionComponentBinding[] } {
  const actions: UIEventItem[] = [];
  const componentBindings: SectionComponentBinding[] = [];

  oauthList.forEach((oa) => {
    const providerKey = (oa.provider || "google").trim().toLowerCase();
    const displayName =
      PROVIDER_DISPLAY_NAMES[providerKey] ||
      providerKey.charAt(0).toUpperCase() + providerKey.slice(1);
    const pascal = toPascalWord(providerKey) || "Social";
    const actionId = `act-auth-social-${providerKey}-${suffix}`;
    const actionName = `signInWith${pascal}`;

    const socialStep: FrontendActionStepDraft = {
      id: `step-${suffix}-social-${providerKey}`,
      order: 1,
      type: "auth",
      name: `Sign In with ${displayName}`,
      authOperation: "signInSocial",
      authProvider: providerKey,
      authCallbackUrl: callbackUrl,
      authOutputVariable: "authResult",
      enableOnError: true,
      onErrorSteps: [
        {
          id: `step-${suffix}-social-${providerKey}-err`,
          order: 1,
          type: "notification",
          notifyType: "toast",
          notifyLevel: "error",
          notifyMessage: `authResult?.error?.message || 'Failed to sign in with ${displayName}'`,
        },
      ],
    };

    actions.push({
      id: actionId,
      name: actionName,
      event: "click",
      url: "/api/auth/sign-in/social",
      method: "POST",
      description: `Better Auth ${displayName} OAuth sign-in`,
      actionSteps: [socialStep],
    });

    componentBindings.push({
      id: `comp-${suffix}-social-${providerKey}`,
      name: `${pascal}SignInButton`,
      componentType: "button",
      label: `Continue with ${displayName}`,
      variant: "outline",
      actionId,
      actionName,
      triggerEvent: "click",
    });
  });

  return { actions, componentBindings };
}

interface ExistingStoreNodeLike {
  type?: string;
  data?: {
    label?: string;
    storeName?: string;
  };
}

function resolveUniqueAuthStoreName(
  baseName: string,
  existingNodes: ExistingStoreNodeLike[] = [],
): { storeName: string; label: string } {
  const existingNames = new Set(
    existingNodes
      .filter((n) => n.type === "state_store")
      .flatMap((n) => [
        (n.data?.storeName || "").trim().toLowerCase(),
        (n.data?.label || "").trim().toLowerCase(),
      ])
      .filter(Boolean),
  );
  const cleanBase = baseName.replace(/Store$/i, "");
  let candidate = cleanBase;
  let counter = 2;
  while (
    existingNames.has(candidate.toLowerCase()) ||
    existingNames.has(`${candidate}Store`.toLowerCase())
  ) {
    candidate = `${cleanBase}${counter}`;
    counter++;
  }
  return {
    storeName: candidate,
    label: `${candidate}Store`,
  };
}

interface AuthInputFieldSpec {
  name: "name" | "email" | "password";
  elementName: string;
  label: string;
  placeholder: string;
  inputType: "text" | "email" | "password";
  description: string;
}

function buildCredentialsAuthSection(options: {
  mode: "signIn" | "signUp";
  redirectUrl: string;
  authNodeData?: AuthTemplateNodeData;
  existingNodes?: ExistingStoreNodeLike[];
}): {
  section: PageSection;
  stateStore?: AuthTemplateStateStore;
  unmountCleanup?: PageUnmountCleanupConfig;
} {
  const { mode, redirectUrl, authNodeData, existingNodes = [] } = options;
  const isSignUp = mode === "signUp";
  const suffix = createUniqueSuffix();
  const emailPasswordEnabled = authNodeData?.providers?.emailPassword?.enabled !== false;
  const oauthList = resolveOAuthProviders(authNodeData as Partial<BetterAuthV16NodeData>);

  const stateObjects: PageStateObject[] = [];
  const actions: UIEventItem[] = [];
  const componentBindings: SectionComponentBinding[] = [];
  let stateStore: AuthTemplateStateStore | undefined;
  let unmountCleanup: PageUnmountCleanupConfig | undefined;

  if (emailPasswordEnabled) {
    const storeId = `store-${suffix}-${isSignUp ? "reg" : "login"}`;
    const { storeName, label: storeLabel } = resolveUniqueAuthStoreName(
      isSignUp ? "RegisterForm" : "LoginForm",
      existingNodes,
    );

    const fieldSpecs: AuthInputFieldSpec[] = [
      ...(isSignUp
        ? [
            {
              name: "name" as const,
              elementName: "NameInput",
              label: "Full Name",
              placeholder: "John Doe",
              inputType: "text" as const,
              description: "User display name",
            },
          ]
        : []),
      {
        name: "email",
        elementName: "EmailInput",
        label: "Email Address",
        placeholder: "name@example.com",
        inputType: "email",
        description: "User email address",
      },
      {
        name: "password",
        elementName: "PasswordInput",
        label: "Password",
        placeholder: "••••••••",
        inputType: "password",
        description: "User password",
      },
    ];

    const storeFields: GlobalStoreField[] = [];
    const storeActions: GlobalStoreAction[] = [];
    const stateObjByName = new Map<string, PageStateObject>();

    fieldSpecs.forEach((spec) => {
      const fieldId = `f-${suffix}-${spec.name}`;
      const stateObjId = `st-obj-${suffix}-${spec.name}`;
      storeFields.push({
        id: fieldId,
        name: spec.name,
        type: "string",
        defaultValue: "",
        description: spec.description,
        actions: ["set", "reset"],
      });
      storeActions.push({
        id: `act-${suffix}-set-${spec.name}`,
        name: `set${toPascalWord(spec.name)}`,
        targetFieldName: spec.name,
        targetFieldId: fieldId,
        actionType: "set",
        defaultManipulatorType: "setter",
      });
      const stateObj: PageStateObject = {
        id: stateObjId,
        name: spec.name,
        type: "string",
        defaultValue: "",
        storeId,
        storeName: storeLabel,
        fieldId,
        description: spec.description,
      };
      stateObjects.push(stateObj);
      stateObjByName.set(spec.name, stateObj);
    });

    stateStore = {
      id: storeId,
      label: storeLabel,
      storeName,
      description: isSignUp
        ? "Zustand form state store for user registration inputs"
        : "Zustand form state store for user sign-in inputs",
      fields: storeFields,
      actions: storeActions,
    };

    unmountCleanup = {
      enabled: true,
      resetStoreIds: [storeId],
      resetFields: [],
    };

    const actionId = `act-auth-${isSignUp ? "signup" : "signin"}-${suffix}`;
    const actionName = isSignUp ? "signUpEmail" : "signInEmail";

    const makeStoreSource = (stateKey: "name" | "email" | "password") => ({
      kind: "state_var" as const,
      sourceType: "store" as const,
      storeNodeId: storeId,
      storeName: storeLabel,
      stateKey,
    });

    const authStep: FrontendActionStepDraft = {
      id: `step-${suffix}-auth`,
      order: 1,
      type: "auth",
      name: isSignUp ? "Sign Up Email" : "Sign In Email",
      authOperation: isSignUp ? "signUpEmail" : "signInEmail",
      ...(isSignUp ? { authNameSource: makeStoreSource("name") } : {}),
      authEmailSource: makeStoreSource("email"),
      authPasswordSource: makeStoreSource("password"),
      authCallbackUrl: redirectUrl,
      authOutputVariable: "authResult",
      enableOnError: true,
      onErrorSteps: [
        {
          id: `step-${suffix}-err`,
          order: 1,
          type: "notification",
          notifyType: "toast",
          notifyLevel: "error",
          notifyMessage: isSignUp
            ? "authResult?.error?.message || 'Failed to create account'"
            : "authResult?.error?.message || 'Invalid email or password'",
        },
      ],
      enableOnSuccess: true,
      onSuccessSteps: [
        {
          id: `step-${suffix}-success-toast`,
          order: 1,
          type: "notification",
          notifyType: "toast",
          notifyLevel: "success",
          notifyMessage: isSignUp
            ? "Account created successfully!"
            : "Signed in successfully!",
        },
        {
          id: `step-${suffix}-success-nav`,
          order: 2,
          type: "navigation",
          name: `Redirect to ${redirectUrl}`,
          navType: "route",
          targetRoute: redirectUrl,
          navCondition: "direct",
          navMethod: "router_push",
        },
      ],
    };

    actions.push({
      id: actionId,
      name: actionName,
      event: "submit",
      url: isSignUp ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email",
      method: "POST",
      description: isSignUp
        ? "Better Auth new user registration (authClient.signUp.email)"
        : "Better Auth credentials verification (authClient.signIn.email)",
      actionSteps: [authStep],
    });

    const formElements: ComponentElementBinding[] = [
      ...fieldSpecs.map((spec) => ({
        id: `el-${suffix}-${spec.name}`,
        name: spec.elementName,
        elementType: "input" as const,
        label: spec.label,
        placeholder: spec.placeholder,
        valueStateId: stateObjByName.get(spec.name)!.id,
        valueStateName: spec.name,
        valueStoreName: storeLabel,
        valueSourceType: "store" as const,
        triggerEvent: "change" as const,
        propMappings: {
          inputType: spec.inputType,
          placeholder: spec.placeholder,
          onChangeMode: "two_way" as const,
          valueBinding: spec.name,
        },
      })),
      {
        id: `el-${suffix}-submit`,
        name: isSignUp ? "SignUpButton" : "SignInButton",
        elementType: "button" as const,
        label: isSignUp ? "Create Account" : "Sign In with Email",
        variant: "default",
        actionId,
        actionName,
        triggerEvent: "click" as const,
      },
    ];

    componentBindings.push({
      id: `comp-${suffix}-form`,
      name: isSignUp ? "RegistrationForm" : "SignInForm",
      componentType: "card",
      label: isSignUp ? "Registration Form" : "Sign In Form",
      description: isSignUp
        ? "Create an account with name, email, and password"
        : "Sign in with email and password",
      actionId,
      actionName,
      triggerEvent: "submit",
      elements: formElements,
    });
  }

  if (oauthList.length > 0) {
    const socialItems = buildSocialAuthItems(oauthList, redirectUrl, suffix);
    actions.push(...socialItems.actions);
    componentBindings.push(...socialItems.componentBindings);
  }

  return {
    section: {
      id: `sec-${suffix}-${isSignUp ? "reg" : "login"}`,
      name: isSignUp ? "Registration Form" : "Sign In Form",
      renderMode: "client",
      loadStrategy: "eager",
      states: [],
      stateObjects,
      actions,
      componentBindings,
    },
    stateStore,
    unmountCleanup,
  };
}

/**
 * Builds the default WebPageNode metadata and section/action/component mappings
 * for Auth pages (/login, /register, /dashboard, /unauthorized, /pricing, or custom).
 */
export function buildAuthPageTemplate(options: {
  cleanPath: string;
  isProtected: boolean;
  pageKey?: "signIn" | "signUp" | "dashboard";
  redirects?: RedirectsConfig;
  authNodeData?: AuthTemplateNodeData;
  existingNodes?: ExistingStoreNodeLike[];
}): AuthPageTemplateResult {
  const { cleanPath, isProtected, pageKey, redirects, authNodeData, existingNodes } = options;
  const lower = cleanPath.toLowerCase();
  const signInRedirectUrl = redirects?.signInRedirectUrl || "/dashboard";
  const signUpRedirectUrl = redirects?.signUpRedirectUrl || signInRedirectUrl;

  if (pageKey === "signIn" || lower === "/login" || lower === "/signin" || lower === "/sign-in") {
    const built = buildCredentialsAuthSection({
      mode: "signIn",
      redirectUrl: signInRedirectUrl,
      authNodeData,
      existingNodes,
    });
    return {
      pageLabel: cleanPath === "/signin" || cleanPath === "/sign-in" ? cleanPath : "/login",
      description: "User sign-in and authentication page",
      isAuthPage: true,
      sections: [built.section],
      ...(built.stateStore ? { stateStore: built.stateStore } : {}),
      ...(built.unmountCleanup ? { unmountCleanup: built.unmountCleanup } : {}),
    };
  }

  if (pageKey === "signUp" || lower === "/register" || lower === "/signup" || lower === "/sign-up") {
    const built = buildCredentialsAuthSection({
      mode: "signUp",
      redirectUrl: signUpRedirectUrl,
      authNodeData,
      existingNodes,
    });
    return {
      pageLabel: cleanPath === "/signup" || cleanPath === "/sign-up" ? cleanPath : "/register",
      description: "User registration and account creation page",
      isAuthPage: true,
      sections: [built.section],
      ...(built.stateStore ? { stateStore: built.stateStore } : {}),
      ...(built.unmountCleanup ? { unmountCleanup: built.unmountCleanup } : {}),
    };
  }

  const suffix = createUniqueSuffix();

  if (lower === "/unauthorized") {
    return {
      pageLabel: "/unauthorized",
      description: "Access Denied / 403 Forbidden page",
      sections: [
        {
          id: `sec-${suffix}-unauth`,
          name: "Access Denied Notice",
          renderMode: "client",
          loadStrategy: "eager",
          actions: [],
        },
      ],
    };
  }

  if (lower === "/pricing") {
    return {
      pageLabel: "/pricing",
      description: "Subscription plans and upgrade options",
      sections: [
        {
          id: `sec-${suffix}-pricing`,
          name: "Pricing Plans",
          renderMode: "client",
          loadStrategy: "eager",
          actions: [],
        },
      ],
    };
  }

  if (pageKey === "dashboard" || lower === "/dashboard") {
    return {
      pageLabel: "/dashboard",
      description: "Authenticated user dashboard overview",
      sections: [
        {
          id: `sec-${suffix}-dash`,
          name: "Dashboard Overview",
          renderMode: "server",
          loadStrategy: "eager",
          actions: [
            {
              id: `act-${suffix}-dash`,
              name: "View Dashboard",
              event: "pageLoad",
            },
          ],
        },
      ],
    };
  }

  return {
    pageLabel: cleanPath,
    description: `${cleanPath} page`,
    sections: [
      {
        id: `sec-${suffix}-main`,
        name: "Main Section",
        renderMode: isProtected ? "server" : "client",
        loadStrategy: "eager",
        actions: [
          {
            id: `act-${suffix}-load`,
            name: "pageLoad",
            event: "pageLoad",
          },
        ],
      },
    ],
  };
}
