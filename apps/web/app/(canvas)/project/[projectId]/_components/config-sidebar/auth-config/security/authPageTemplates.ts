import {
  ComponentElementBinding,
  FrontendActionStepDraft,
  OAuthProviderConfig,
  PageSection,
  RedirectsConfig,
  SectionComponentBinding,
  SectionStateVariable,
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

export interface AuthPageTemplateResult {
  pageLabel: string;
  description: string;
  isAuthPage?: boolean;
  sections: PageSection[];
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

function buildCredentialsAuthSection(options: {
  mode: "signIn" | "signUp";
  redirectUrl: string;
  authNodeData?: AuthTemplateNodeData;
}): PageSection {
  const { mode, redirectUrl, authNodeData } = options;
  const isSignUp = mode === "signUp";
  const suffix = createUniqueSuffix();
  const emailPasswordEnabled = authNodeData?.providers?.emailPassword?.enabled !== false;
  const oauthList = resolveOAuthProviders(authNodeData as Partial<BetterAuthV16NodeData>);

  const states: SectionStateVariable[] = [];
  const actions: UIEventItem[] = [];
  const componentBindings: SectionComponentBinding[] = [];

  if (emailPasswordEnabled) {
    const emailState: SectionStateVariable = {
      id: `st-${suffix}-email`,
      name: "email",
      type: "string",
      defaultValue: "",
      description: "User email address",
    };
    const passwordState: SectionStateVariable = {
      id: `st-${suffix}-password`,
      name: "password",
      type: "string",
      defaultValue: "",
      description: "User password",
    };

    if (isSignUp) {
      const nameState: SectionStateVariable = {
        id: `st-${suffix}-name`,
        name: "name",
        type: "string",
        defaultValue: "",
        description: "User display name",
      };
      states.push(nameState, emailState, passwordState);
    } else {
      states.push(emailState, passwordState);
    }

    const actionId = `act-auth-${isSignUp ? "signup" : "signin"}-${suffix}`;
    const actionName = isSignUp ? "signUpEmail" : "signInEmail";

    const authStep: FrontendActionStepDraft = {
      id: `step-${suffix}-auth`,
      order: 1,
      type: "auth",
      name: isSignUp ? "Sign Up Email" : "Sign In Email",
      authOperation: isSignUp ? "signUpEmail" : "signInEmail",
      ...(isSignUp
        ? {
            authNameSource: {
              kind: "state_var",
              stateKey: "name",
              sourceType: "local",
            },
          }
        : {}),
      authEmailSource: {
        kind: "state_var",
        stateKey: "email",
        sourceType: "local",
      },
      authPasswordSource: {
        kind: "state_var",
        stateKey: "password",
        sourceType: "local",
      },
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
      ...(isSignUp
        ? [
            {
              id: `el-${suffix}-name`,
              name: "NameInput",
              elementType: "input" as const,
              label: "Full Name",
              placeholder: "John Doe",
              valueStateId: states[0]!.id,
              valueStateName: "name",
              valueSourceType: "local" as const,
              triggerEvent: "change" as const,
              propMappings: {
                inputType: "text" as const,
                placeholder: "John Doe",
                onChangeMode: "two_way" as const,
                valueBinding: "name",
              },
            },
          ]
        : []),
      {
        id: `el-${suffix}-email`,
        name: "EmailInput",
        elementType: "input" as const,
        label: "Email Address",
        placeholder: "name@example.com",
        valueStateId: emailState.id,
        valueStateName: "email",
        valueSourceType: "local" as const,
        triggerEvent: "change" as const,
        propMappings: {
          inputType: "email" as const,
          placeholder: "name@example.com",
          onChangeMode: "two_way" as const,
          valueBinding: "email",
        },
      },
      {
        id: `el-${suffix}-password`,
        name: "PasswordInput",
        elementType: "input" as const,
        label: "Password",
        placeholder: "••••••••",
        valueStateId: passwordState.id,
        valueStateName: "password",
        valueSourceType: "local" as const,
        triggerEvent: "change" as const,
        propMappings: {
          inputType: "password" as const,
          placeholder: "••••••••",
          onChangeMode: "two_way" as const,
          valueBinding: "password",
        },
      },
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
    id: `sec-${suffix}-${isSignUp ? "reg" : "login"}`,
    name: isSignUp ? "Registration Form" : "Sign In Form",
    renderMode: "client",
    loadStrategy: "eager",
    states,
    actions,
    componentBindings,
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
}): AuthPageTemplateResult {
  const { cleanPath, isProtected, pageKey, redirects, authNodeData } = options;
  const lower = cleanPath.toLowerCase();
  const signInRedirectUrl = redirects?.signInRedirectUrl || "/dashboard";
  const signUpRedirectUrl = redirects?.signUpRedirectUrl || signInRedirectUrl;

  if (pageKey === "signIn" || lower === "/login" || lower === "/signin" || lower === "/sign-in") {
    return {
      pageLabel: cleanPath === "/signin" || cleanPath === "/sign-in" ? cleanPath : "/login",
      description: "User sign-in and authentication page",
      isAuthPage: true,
      sections: [
        buildCredentialsAuthSection({
          mode: "signIn",
          redirectUrl: signInRedirectUrl,
          authNodeData,
        }),
      ],
    };
  }

  if (pageKey === "signUp" || lower === "/register" || lower === "/signup" || lower === "/sign-up") {
    return {
      pageLabel: cleanPath === "/signup" || cleanPath === "/sign-up" ? cleanPath : "/register",
      description: "User registration and account creation page",
      isAuthPage: true,
      sections: [
        buildCredentialsAuthSection({
          mode: "signUp",
          redirectUrl: signUpRedirectUrl,
          authNodeData,
        }),
      ],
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
