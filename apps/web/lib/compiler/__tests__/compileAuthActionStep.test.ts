import { describe, it, expect } from "vitest";
import {
  filterAuthSteps,
  partitionAuthSteps,
  resolveAuthImports,
  renderAuthStep,
  resolveAuthStepRequirements,
} from "../webClients/nextjs/v16/event-generators/authStepResolver";
import { generateSimpleButtonEventTemplate } from "../webClients/nextjs/v16/event-generators/templates/simpleButtonEventTemplate";
import { generateInteractiveFormEventTemplate } from "../webClients/nextjs/v16/event-generators/templates/interactiveFormEventTemplate";
import { generateEventComponent } from "../webClients/nextjs/v16/eventGenerators";
import { generateRouteGroupLayouts } from "../webClients/nextjs/v16/layoutGenerators";
import { generateSectionComponent } from "../webClients/nextjs/v16/sectionGenerators";
import { compileNextjsV16WebClient } from "../webClients/nextjs/v16";
import { buildAuthPageTemplate } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/auth-config/security/authPageTemplates";
import type { FrontendActionStepDraft, PageSection } from "@workspace/canvas";
import type { BackendNode, BackendEdge } from "@/types/canvas";
import type { PageInfo } from "../webClients/nextjs/v16/types";

describe("compileAuthActionStep - authStepResolver & event templates", () => {
  it("filters and partitions auth steps around API call step", () => {
    const steps: FrontendActionStepDraft[] = [
      { id: "s1", order: 1, type: "auth", authOperation: "signInSocial", authProvider: "github" },
      { id: "s2", order: 2, type: "api_call", endpointId: "ep1" },
      { id: "s3", order: 3, type: "auth", authOperation: "signOut" },
    ];

    const authSteps = filterAuthSteps(steps);
    expect(authSteps).toHaveLength(2);

    const { preAuthSteps, postAuthSteps } = partitionAuthSteps(steps, true);
    expect(preAuthSteps).toHaveLength(1);
    expect(preAuthSteps[0]?.authOperation).toBe("signInSocial");
    expect(postAuthSteps).toHaveLength(1);
    expect(postAuthSteps[0]?.authOperation).toBe("signOut");
  });

  it("renders code for various auth operations", () => {
    const map = new Map<string, string>();
    const ctx = {};

    const signOutCode = renderAuthStep(
      { id: "a1", order: 1, type: "auth", authOperation: "signOut" },
      map,
      ctx
    );
    expect(signOutCode).toContain("await authClient.signOut();");

    const socialCode = renderAuthStep(
      {
        id: "a2",
        order: 1,
        type: "auth",
        authOperation: "signInSocial",
        authProvider: "github",
        authCallbackUrl: "/dashboard",
      },
      map,
      ctx
    );
    expect(socialCode).toContain(
      'await authClient.signIn.social({ provider: "github", callbackURL: "/dashboard" });'
    );

    const sessionCode = renderAuthStep(
      {
        id: "a3",
        order: 1,
        type: "auth",
        authOperation: "getSession",
        authOutputVariable: "mySession",
      },
      map,
      ctx
    );
    expect(sessionCode).toContain("const mySession = await authClient.getSession();");
  });

  it("resolves store and param requirements for auth steps", () => {
    const steps: FrontendActionStepDraft[] = [
      {
        id: "a1",
        order: 1,
        type: "auth",
        authOperation: "signInWithEmail",
        authEmailSource: { kind: "state_var", storeName: "UserStore", stateKey: "email" },
        authPasswordSource: { kind: "route_param", paramName: "token" },
      },
    ];

    const reqs = resolveAuthStepRequirements(steps);
    expect(reqs.storeNames).toEqual(["User"]);
    expect(reqs.needsUseParams).toBe(true);
    expect(reqs.needsUseSearchParams).toBe(false);
  });

  it("generates simpleButtonEventTemplate with authClient import and signOut call", () => {
    const code = generateSimpleButtonEventTemplate({
      componentName: "LogoutButton",
      eventName: "Logout",
      eventType: "click",
      url: "",
      upperMethod: "POST",
      typeDefs: ["export interface LogoutButtonProps { onTrigger?: () => void; }"],
      actionSteps: [
        {
          id: "step-logout",
          order: 1,
          type: "auth",
          authOperation: "signOut",
        },
        {
          id: "step-nav",
          order: 2,
          type: "navigation",
          targetRoute: "/login",
        },
      ],
    });

    expect(code).toContain('import { authClient } from "@/lib/auth-client";');
    expect(code).toContain("await authClient.signOut();");
    expect(code).toContain("router.push(`/login`);");
  });

  it("generateEventComponent treats action with auth step as active execution, not pure navigation", () => {
    const code = generateEventComponent(
      "Logout",
      "click",
      "",
      "POST",
      "LogoutAction",
      "/login",
      "Login",
      false,
      undefined,
      undefined,
      undefined,
      {
        id: "evt-logout",
        name: "Logout",
        event: "click",
        actionSteps: [
          {
            id: "s1",
            order: 1,
            type: "auth",
            authOperation: "signOut",
          },
          {
            id: "s2",
            order: 2,
            type: "navigation",
            targetRoute: "/login",
          },
        ],
      }
    );

    // Must NOT be a passive <Link href="/login"> component
    expect(code).not.toContain('import Link from "next/link";');
    // Must be a client component invoking authClient.signOut()
    expect(code).toContain('import { authClient } from "@/lib/auth-client";');
    expect(code).toContain("await authClient.signOut();");
  });

  it("generateRouteGroupLayouts compiles layout sections with configured auth actions into standalone action files and connects them to SidebarActionButton", () => {
    const layoutNode: BackendNode = {
      id: "node-layout-private",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        isLayout: true,
        label: "layout",
        routeGroup: "private",
        sections: [
          {
            id: "sec-nav",
            name: "App Sidebar Navigation",
            renderMode: "server",
            loadStrategy: "eager",
            actions: [
              {
                id: "act-logout",
                name: "logout",
                event: "click",
                actionSteps: [
                  {
                    id: "step-auth-logout",
                    order: 1,
                    type: "auth",
                    authOperation: "signOut",
                  },
                ],
              },
            ],
            componentBindings: [
              {
                id: "comp-sidebar",
                name: "AppSidebar",
                componentType: "sidebar",
                propMappings: {
                  sidebarStaticItems: [
                    { id: "item-dash", name: "Dashboard", link: "/dashboard" },
                    { id: "item-logout", name: "Logout", actionName: "logout" },
                  ],
                },
              },
            ],
          },
          {
            id: "sec-children",
            name: "Page Content ({children})",
            renderMode: "server",
            loadStrategy: "eager",
            actions: [],
            componentBindings: [],
          },
        ],
      },
    };

    const pagesInfo: PageInfo[] = [
      {
        nodeId: layoutNode.id,
        label: "PrivateLayout",
        slug: "private-layout",
        routePath: "/dashboard",
        componentName: "PrivateLayout",
        isLayout: true,
        routeGroup: "private",
        routeGroupPath: "(private)",
        isRoot: false,
        accessType: "private",
      },
      {
        nodeId: "node-page-dash",
        label: "DashboardPage",
        slug: "dashboard",
        routePath: "/dashboard",
        componentName: "DashboardPage",
        isLayout: false,
        routeGroup: "private",
        routeGroupPath: "(private)",
        isRoot: false,
        accessType: "private",
      },
    ];

    const authNode: BackendNode = {
      id: "auth-1",
      type: "auth",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Auth",
      },
    };

    const files = generateRouteGroupLayouts(
      pagesInfo,
      true,
      undefined,
      [layoutNode, authNode],
      [],
      authNode,
    );

    // 1. Emits standalone LogoutAction file inside layout _components
    const logoutActionFile = files.find((f) => f.filename === "app/(private)/_components/LogoutAction.tsx");
    expect(logoutActionFile).toBeDefined();
    expect(logoutActionFile?.content).toContain("export async function handleLogoutAction");
    expect(logoutActionFile?.content).toContain("await authClient.signOut();");

    // 2. Emits SidebarActionButton that imports and calls handleLogoutAction
    const sidebarActionBtnFile = files.find((f) => f.filename === "app/(private)/_components/SidebarActionButton.tsx");
    expect(sidebarActionBtnFile).toBeDefined();
    expect(sidebarActionBtnFile?.content).toContain('import { handleLogoutAction } from "./LogoutAction";');
    expect(sidebarActionBtnFile?.content).toContain('"logout": (ctx?: SidebarActionContext) => handleLogoutAction(ctx)');

    // 3. Emits layout.tsx using <SidebarActionButton actionName="logout"
    const layoutFile = files.find((f) => f.filename === "app/(private)/layout.tsx");
    expect(layoutFile).toBeDefined();
    expect(layoutFile?.content).toContain('<SidebarActionButton actionName="logout" actionId="" eventType="click" tooltip="Logout"');
  });

  it("generateSectionComponent generates decoupled action handlers and binds them to mapped UI components", () => {
    const section: PageSection = {
      id: "sec-main",
      name: "Main Section",
      renderMode: "client",
      actions: [
        {
          id: "act-submit",
          name: "SubmitForm",
          event: "click",
        },
      ],
      componentBindings: [
        {
          id: "btn-submit",
          name: "SubmitButton",
          componentType: "button",
          label: "Submit Order",
          actionId: "act-submit",
          actionName: "SubmitForm",
        },
      ],
    };

    const eventComponents = [
      {
        componentName: "SubmitFormAction",
        eventName: "SubmitForm",
        eventType: "click",
        url: "/api/orders",
        method: "POST",
        eventItem: {
          id: "act-submit",
          name: "SubmitForm",
          event: "click",
        },
      },
    ];

    const code = generateSectionComponent(section, "MainSection", eventComponents);

    // Mapped component imports the decoupled action handler
    expect(code).toContain('import { handleSubmitFormAction } from "./SubmitFormAction";');

    // Mapped button attaches the function to its onClick
    expect(code).toContain("onClick={async () => { await handleSubmitFormAction({ onTrigger }); }}");

    // No duplicate unmapped fallback button rendered
    expect(code).not.toContain("<SubmitFormAction onTrigger={onTrigger} />");
  });

  it("compiles Auth action with optional On Error and On Success blocks", () => {
    const authStep: FrontendActionStepDraft = {
      id: "step-auth-login",
      order: 1,
      type: "auth",
      authOperation: "signInWithEmail",
      authOutputVariable: "authResult",
      enableOnError: true,
      onErrorSteps: [
        {
          id: "step-err-toast",
          order: 1,
          type: "notification",
          notifyType: "toast",
          notifyLevel: "error",
          notifyMessage: "authResult?.error?.message || 'Invalid email or password'",
        },
        {
          id: "step-err-reset",
          order: 2,
          type: "reset_form",
        },
      ],
      enableOnSuccess: true,
      onSuccessSteps: [
        {
          id: "step-succ-toast",
          order: 1,
          type: "notification",
          notifyType: "toast",
          notifyLevel: "success",
          notifyMessage: "Welcome back!",
        },
        {
          id: "step-succ-nav",
          order: 2,
          type: "navigation",
          targetRoute: "/dashboard",
        },
      ],
    };

    const map = new Map<string, string>();
    const code = renderAuthStep(authStep, map, {});

    // Generates the authClient signIn call
    expect(code).toContain("const authResult = await authClient.signIn.email");

    // Generates the On Error branch guard
    expect(code).toContain("if (authResult?.error) {");
    expect(code).toContain('toast.error(String(authResult?.error?.message || \'Invalid email or password\'));');
    expect(code).toContain('(document.querySelector("form") as HTMLFormElement)?.reset?.();');
    expect(code).toContain("return;");

    // Generates the On Success branch
    expect(code).toContain("else {");
    expect(code).toContain('toast.success("Welcome back!");');
    expect(code).toContain('router.push("/dashboard");');

    // Resolves imports: includes both authClient and toast from sonner
    const imports = resolveAuthImports([authStep]);
    expect(imports.importStatement).toContain('import { authClient } from "@/lib/auth-client";');
    expect(imports.importStatement).toContain('import { toast } from "sonner";');

    // Resolves requirements: includes useRouter for the nested navigation step
    const reqs = resolveAuthStepRequirements([authStep]);
    expect(reqs.needsUseRouter).toBe(true);
    expect(reqs.needsToast).toBe(true);
  });

  it("compiles simpleButtonEventTemplate with child navigation in Auth On Success block", () => {
    const code = generateSimpleButtonEventTemplate({
      componentName: "SignOutButton",
      eventName: "SignOut",
      eventType: "click",
      url: "",
      upperMethod: "POST",
      typeDefs: ["export interface SignOutButtonProps { onTrigger?: () => void; }"],
      actionSteps: [
        {
          id: "step-signout",
          order: 1,
          type: "auth",
          authOperation: "signOut",
          authOutputVariable: "signOutResult",
          enableOnSuccess: true,
          onSuccessSteps: [
            {
              id: "step-nav-login",
              order: 1,
              type: "navigation",
              targetRoute: "/login",
            },
          ],
        },
      ],
    });

    expect(code).toContain('import { authClient } from "@/lib/auth-client";');
    expect(code).toContain('import { useRouter } from "next/navigation";');
    expect(code).toContain("const signOutResult = await authClient.signOut();");
    expect(code).toContain("if (!signOutResult?.error) {");
    expect(code).toContain('router.push("/login");');
  });

  it("compiles mapped login & register WebPageNodes into section forms wired to authClient action handlers", () => {
    const authNode: BackendNode = {
      id: "node-auth",
      type: "auth",
      position: { x: -200, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Auth Server",
        framework: "better_auth",
        redirects: {
          signInPageUrl: "/login",
          signUpPageUrl: "/register",
          signInRedirectUrl: "/dashboard",
          signUpRedirectUrl: "/onboarding",
        },
        providers: {
          emailPassword: { enabled: true, requireVerification: false, minLength: 8 },
          socialEnabled: true,
          oauth: [
            {
              id: "oa-google",
              provider: "google",
              clientIdEnv: "GOOGLE_CLIENT_ID",
              clientSecretEnv: "GOOGLE_CLIENT_SECRET",
            },
          ],
        },
      },
    };

    const webAppNode: BackendNode = {
      id: "node-webapp",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Portal",
        appSlug: "portal",
        authNodeId: "node-auth",
      },
    };

    const loginTpl = buildAuthPageTemplate({
      cleanPath: "/login",
      isProtected: false,
      pageKey: "signIn",
      redirects: authNode.data.redirects,
      authNodeData: authNode.data,
    });
    const regTpl = buildAuthPageTemplate({
      cleanPath: "/register",
      isProtected: false,
      pageKey: "signUp",
      redirects: authNode.data.redirects,
      authNodeData: authNode.data,
    });

    const loginStoreNode: BackendNode = {
      id: loginTpl.stateStore!.id,
      type: "state_store",
      position: { x: -160, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: loginTpl.stateStore!.label,
        storeName: loginTpl.stateStore!.storeName,
        targetWebAppId: "node-webapp",
        fields: loginTpl.stateStore!.fields,
        actions: loginTpl.stateStore!.actions,
      },
    };

    const regStoreNode: BackendNode = {
      id: regTpl.stateStore!.id,
      type: "state_store",
      position: { x: -160, y: 200 },
      fractionalIndex: "a3",
      data: {
        label: regTpl.stateStore!.label,
        storeName: regTpl.stateStore!.storeName,
        targetWebAppId: "node-webapp",
        fields: regTpl.stateStore!.fields,
        actions: regTpl.stateStore!.actions,
      },
    };

    const loginNode: BackendNode = {
      id: "node-login",
      type: "webPage",
      position: { x: 200, y: 0 },
      fractionalIndex: "a4",
      data: {
        label: loginTpl.pageLabel,
        path: "/login",
        appSlug: "portal",
        isAuthPage: true,
        unmountCleanup: loginTpl.unmountCleanup,
        sections: loginTpl.sections,
      },
    };

    const registerNode: BackendNode = {
      id: "node-register",
      type: "webPage",
      position: { x: 200, y: 200 },
      fractionalIndex: "a5",
      data: {
        label: regTpl.pageLabel,
        path: "/register",
        appSlug: "portal",
        isAuthPage: true,
        unmountCleanup: regTpl.unmountCleanup,
        sections: regTpl.sections,
      },
    };

    const edges: BackendEdge[] = [
      {
        id: "e-auth-app",
        source: "node-auth",
        target: "node-webapp",
        sourceHandle: "auth-out",
        targetHandle: "auth-in",
        type: "connection",
        fractionalIndex: "a0",
      },
      {
        id: "e-app-login",
        source: "node-webapp",
        target: "node-login",
        sourceHandle: "public-in",
        targetHandle: "page-in",
        type: "connection",
        fractionalIndex: "a1",
      },
      {
        id: "e-app-reg",
        source: "node-webapp",
        target: "node-register",
        sourceHandle: "public-in",
        targetHandle: "page-in",
        type: "connection",
        fractionalIndex: "a2",
      },
    ];

    const result = compileNextjsV16WebClient(
      [loginNode, registerNode],
      [],
      [],
      [webAppNode, loginNode, registerNode, loginStoreNode, regStoreNode, authNode],
      edges,
      "AuthMappedProject",
      [],
      "portal",
      webAppNode,
    );

    const loginStoreFile = result.files.find((f) => f.filename === "lib/stores/useLoginFormStore.ts");
    expect(loginStoreFile).toBeDefined();
    expect(loginStoreFile?.content).toContain("email: string;");
    expect(loginStoreFile?.content).toContain("password: string;");
    expect(loginStoreFile?.content).toContain("reset: () => set(initialState)");

    const regStoreFile = result.files.find((f) => f.filename === "lib/stores/useRegisterFormStore.ts");
    expect(regStoreFile).toBeDefined();
    expect(regStoreFile?.content).toContain("name: string;");
    expect(regStoreFile?.content).toContain("email: string;");
    expect(regStoreFile?.content).toContain("password: string;");

    const loginPageFile = result.files.find((f) => f.filename === "app/(public)/login/page.tsx");
    expect(loginPageFile?.content).toContain("SignInFormSection");
    expect(loginPageFile?.content).toContain("useLoginFormStore.getState().reset();");
    expect(result.files.find((f) => f.filename === "app/(public)/login/_components/LoginForm.tsx")).toBeUndefined();

    const regPageFile = result.files.find((f) => f.filename === "app/(public)/register/page.tsx");
    expect(regPageFile?.content).toContain("RegistrationFormSection");
    expect(regPageFile?.content).toContain("useRegisterFormStore.getState().reset();");

    const loginSectionFile = result.files.find((f) =>
      f.filename.endsWith("login/_components/sign-in-form/SignInFormSection.tsx"),
    );
    expect(loginSectionFile).toBeDefined();
    expect(loginSectionFile?.content).toContain('import { useLoginFormStore } from "@/lib/stores";');
    expect(loginSectionFile?.content).toContain("const email = useLoginFormStore((s) => s.email);");
    expect(loginSectionFile?.content).toContain("const setEmail = useLoginFormStore((s) => s.setEmail);");
    expect(loginSectionFile?.content).toContain("const password = useLoginFormStore((s) => s.password);");
    expect(loginSectionFile?.content).toContain("const setPassword = useLoginFormStore((s) => s.setPassword);");
    expect(loginSectionFile?.content).toContain('type="email"');
    expect(loginSectionFile?.content).toContain('type="password"');
    expect(loginSectionFile?.content).toContain("onChange={(e) => setEmail(e.target.value)}");
    expect(loginSectionFile?.content).toContain("onChange={(e) => setPassword(e.target.value)}");
    expect(loginSectionFile?.content).toContain("handleSigninwithemailAction({ onTrigger })");
    expect(loginSectionFile?.content).toContain("handleSigninwithgoogleAction");

    const loginActionFile = result.files.find((f) =>
      f.filename.endsWith("login/_components/sign-in-form/SigninwithemailAction.tsx"),
    );
    expect(loginActionFile).toBeDefined();
    expect(loginActionFile?.content).toContain('import { useLoginFormStore } from "@/lib/stores";');
    expect(loginActionFile?.content).toContain("await authClient.signIn.email({ email: String(useLoginFormStore.getState().email), password: String(useLoginFormStore.getState().password)");
    expect(loginActionFile?.content).toContain('router.push("/dashboard");');
    expect(loginActionFile?.content).not.toContain("executeApiAction");

    const regActionFile = result.files.find((f) =>
      f.filename.endsWith("register/_components/registration-form/SignupwithemailAction.tsx"),
    );
    expect(regActionFile).toBeDefined();
    expect(regActionFile?.content).toContain('import { useRegisterFormStore } from "@/lib/stores";');
    expect(regActionFile?.content).toContain("await authClient.signUp.email({ email: String(useRegisterFormStore.getState().email), password: String(useRegisterFormStore.getState().password), name: String(useRegisterFormStore.getState().name)");
    expect(regActionFile?.content).toContain('router.push("/onboarding");');
  });

  it("wires useParams and useSearchParams in simpleButtonEventTemplate when auth inputs use route_param or query_param", () => {
    const code = generateSimpleButtonEventTemplate({
      componentName: "SwitchOrgButton",
      eventName: "SwitchOrg",
      eventType: "click",
      url: "",
      upperMethod: "POST",
      typeDefs: ["export interface SwitchOrgButtonProps { onTrigger?: () => void; }"],
      actionSteps: [
        {
          id: "step-org",
          order: 1,
          type: "auth",
          authOperation: "setActiveOrg",
          authOrgIdSource: { kind: "route_param", paramName: "orgId" },
        },
      ],
    });

    expect(code).toContain('import { useParams } from "next/navigation";');
    expect(code).toContain("const routeParams = ctx.routeParams;");
    expect(code).toContain("const routeParams = useParams();");
    expect(code).toContain('await authClient.organization.setActive({ organizationId: String(routeParams?.["orgId"]) });');
  });

  it("renders onExecutingSteps before authClient call and wires toast/hook dependencies", () => {
    const code = generateSimpleButtonEventTemplate({
      componentName: "SignInButton",
      eventName: "SignIn",
      eventType: "click",
      url: "",
      upperMethod: "POST",
      typeDefs: ["export interface SignInButtonProps { onTrigger?: () => void; }"],
      actionSteps: [
        {
          id: "step-auth",
          order: 1,
          type: "auth",
          authOperation: "signOut",
          enableOnExecuting: true,
          onExecutingSteps: [
            {
              id: "exec-1",
              order: 1,
              type: "hook_call",
              hookNodeId: "local:section:sec-1",
              hookName: "isLoading",
              hookCallMode: "setter",
              hookSetterName: "setIsLoading",
              hookValueSource: { kind: "literal", value: "true" },
            },
            {
              id: "exec-2",
              order: 2,
              type: "notification",
              notifyType: "toast",
              notifyLevel: "info",
              notifyMessage: "Signing out...",
            },
          ],
          enableOnSuccess: true,
          onSuccessSteps: [
            {
              id: "ok-1",
              order: 1,
              type: "navigation",
              targetRoute: "/login",
            },
          ],
        },
      ],
    });

    expect(code).toContain('import { toast } from "sonner";');
    const execIdx = code.indexOf("setIsLoading(");
    const toastIdx = code.indexOf('toast.info("Signing out...");');
    const callIdx = code.indexOf("await authClient.signOut();");
    const navIdx = code.indexOf('router.push("/login");');
    expect(execIdx).toBeGreaterThan(-1);
    expect(toastIdx).toBeGreaterThan(execIdx);
    expect(callIdx).toBeGreaterThan(toastIdx);
    expect(navIdx).toBeGreaterThan(callIdx);
  });

  it("renders api_call onExecutingSteps, onSuccessSteps, and onErrorSteps around executeApiAction", () => {
    const code = generateSimpleButtonEventTemplate({
      componentName: "SaveOrderButton",
      eventName: "SaveOrder",
      eventType: "click",
      url: "http://localhost:3001/orders",
      upperMethod: "POST",
      typeDefs: ["export interface SaveOrderButtonProps { onTrigger?: () => void; }"],
      actionSteps: [
        {
          id: "step-api",
          order: 1,
          type: "api_call",
          serviceNodeId: "svc-1",
          endpointId: "ep-1",
          enableOnExecuting: true,
          onExecutingSteps: [
            {
              id: "api-exec-1",
              order: 1,
              type: "hook_call",
              hookNodeId: "local:section:sec-1",
              hookName: "isSaving",
              hookCallMode: "setter",
              hookSetterName: "setIsSaving",
              hookValueSource: { kind: "literal", value: "true" },
            },
          ],
          enableOnSuccess: true,
          onSuccessSteps: [
            {
              id: "api-ok-1",
              order: 1,
              type: "notification",
              notifyType: "toast",
              notifyLevel: "success",
              notifyMessage: "Order saved",
            },
          ],
          enableOnError: true,
          onErrorSteps: [
            {
              id: "api-err-1",
              order: 1,
              type: "notification",
              notifyType: "toast",
              notifyLevel: "error",
            },
          ],
        },
      ],
    });

    expect(code).toContain('import { toast } from "sonner";');
    const execIdx = code.indexOf('setIsSaving("true");');
    const callIdx = code.indexOf("const result = await executeApiAction");
    const errIdx = code.indexOf("if (result?.error || (typeof result?.status === \"number\" && result.status >= 400))");
    const okIdx = code.indexOf('toast.success("Order saved");');
    expect(execIdx).toBeGreaterThan(-1);
    expect(callIdx).toBeGreaterThan(execIdx);
    expect(errIdx).toBeGreaterThan(callIdx);
    expect(okIdx).toBeGreaterThan(errIdx);
  });
});
