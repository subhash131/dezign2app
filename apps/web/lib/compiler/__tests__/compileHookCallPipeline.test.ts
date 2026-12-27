import { describe, it, expect } from "vitest";
import path from "node:path";
import ts from "typescript";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
} from "@workspace/canvas";
import { compileMonorepo } from "../compileMonorepo";
import type { BackendNode } from "@/types/canvas";
import { generateLifecycleHandlerTemplate } from "../webClients/nextjs/v16/event-generators/templates/lifecycleHandlerTemplate";
import { generateSimpleButtonEventTemplate } from "../webClients/nextjs/v16/event-generators/templates/simpleButtonEventTemplate";
import { generateInteractiveFormEventTemplate } from "../webClients/nextjs/v16/event-generators/templates/interactiveFormEventTemplate";
import type { FrontendActionStepDraft } from "@workspace/canvas/types";

describe("hook_call pipeline compilation", () => {
  const hookSetterStep: FrontendActionStepDraft = {
    id: "step-hook-1",
    order: 2,
    type: "hook_call",
    hookNodeId: "local:section:sec-1",
    hookId: "h-1",
    hookName: "state2",
    hookType: "useState",
    hookCallMode: "setter",
    hookSetterName: "setState2",
    hookValueSource: { kind: "literal", value: "ready" },
  };

  it("emits hook_call setter callbacks in lifecycle handlers and returns hookCallbackKeys", () => {
    const result = generateLifecycleHandlerTemplate({
      componentName: "LoadSectionAction",
      eventName: "pageLoad",
      eventType: "onMount",
      url: "#",
      upperMethod: "GET",
      typeDefs: [],
      actionSteps: [hookSetterStep],
    });

    expect(result.hookCallbackKeys).toEqual(["setState2"]);
    expect(result.code).toContain("hooks?: {");
    expect(result.code).toMatch(/setState2\?:\s*\(value:\s*string\)\s*=>\s*void;/);
    expect(result.code).not.toMatch(/:\s*any\b|\bas\s+unknown\b/);
    expect(result.code).toContain('ctx.hooks?.setState2?.("ready");');
  });

  it("emits hook_call callbacks and threads hooks prop in simple button handlers", () => {
    const code = generateSimpleButtonEventTemplate({
      componentName: "SaveButton",
      eventName: "Save",
      eventType: "click",
      url: "https://api.example.com/save",
      upperMethod: "POST",
      typeDefs: [
        "export interface SaveButtonProps { onTrigger?: (...args: (string | number | boolean | null | undefined | object)[]) => string | number | boolean | null | undefined | object | void; }",
      ],
      actionSteps: [
        { id: "api-1", order: 1, type: "api_call" },
        hookSetterStep,
        {
          id: "step-hook-fn",
          order: 3,
          type: "hook_call",
          hookNodeId: "hook-1",
          hookId: "h-2",
          hookName: "refreshFeed",
          hookCallMode: "call",
          outputVariable: "feedRes",
          hookBindings: [{ argName: "limit", source: { kind: "literal", value: "10" } }],
        },
      ],
    });

    expect(code).toContain("hooks?: {");
    expect(code).toMatch(/setState2\?:\s*\(value:\s*string\)\s*=>\s*void;/);
    expect(code).toContain("refreshFeed?:");
    expect(code).not.toMatch(/:\s*any\b|\bpayload\?:\s*unknown\b|\(\.\.\.args:\s*unknown\[\]\)/);
    expect(code).toContain('ctx.hooks?.setState2?.("ready");');
    expect(code).toContain('const feedRes = ctx.hooks?.refreshFeed?.("10");');
    expect(code).toContain("{ onTrigger, hooks }");
  });

  it("emits pre-API hook_call dispatch and post-API setter in interactive form handlers", () => {
    const code = generateInteractiveFormEventTemplate({
      componentName: "SubmitForm",
      eventName: "Submit",
      eventType: "submit",
      url: "https://api.example.com/items",
      upperMethod: "POST",
      typeDefs: [
        "export interface SubmitFormProps { onTrigger?: (...args: unknown[]) => unknown; }",
      ],
      params: {
        methodBadgeClass: "",
        mergedPathParams: [],
        mergedQueryParams: [],
        mergedHeaders: [],
        bodyFields: [{ id: "field-1", name: "title", type: "string", required: true }],
        rawJsonTemplate: "",
        inferredJsonFields: [],
        isBodyAllowedMethod: true,
        hasPathParams: false,
        hasQueryParams: false,
        hasHeaders: false,
        hasBodyFields: true,
        hasRawJson: false,
        hasFields: true,
        upperMethod: "POST",
        pathParamsDefault: "{}",
        queryParamsDefault: "{}",
        headersDefault: "{}",
        bodyFieldsDefault: '{ title: "" }',
        defaultRawJsonString: '""',
      },
      actionSteps: [
        {
          id: "step-dispatch",
          order: 0,
          type: "hook_call",
          hookNodeId: "local:section:sec-1",
          hookId: "h-red",
          hookName: "formState",
          hookType: "useReducer",
          hookCallMode: "dispatch",
          hookActionName: "SUBMIT_START",
        },
        { id: "api-1", order: 1, type: "api_call" },
        hookSetterStep,
      ],
    });

    expect(code).toContain('ctx.hooks?.dispatch?.({ type: "SUBMIT_START" });');
    expect(code).toContain('ctx.hooks?.setState2?.("ready");');
    expect(code).toContain("{ onTrigger, hooks }");
  });

  it("captures event_target snapshots for hook_call steps in both simple button and form templates", () => {
    const eventTargetStep: FrontendActionStepDraft = {
      id: "step-hook-evt",
      order: 1,
      type: "hook_call",
      hookNodeId: "local:section:sec-1",
      hookId: "h-email",
      hookName: "email",
      hookType: "useState",
      hookCallMode: "setter",
      hookSetterName: "setEmail",
      hookValueSource: {
        kind: "event_target",
        targetRef: "currentTarget",
        propPath: "value",
      },
    };

    const nestedAndHyphenStep: FrontendActionStepDraft = {
      id: "step-hook-call",
      order: 2,
      type: "hook_call",
      hookNodeId: "hook-1",
      hookId: "h-fn",
      hookName: "recordMeta",
      hookCallMode: "call",
      hookBindings: [
        {
          argName: "fileName",
          source: { kind: "event_target", targetRef: "target", propPath: "files[0].name" },
        },
        {
          argName: "aria",
          source: { kind: "event_target", targetRef: "currentTarget", propPath: "aria-label" },
        },
      ],
    };

    const buttonCode = generateSimpleButtonEventTemplate({
      componentName: "PickItemButton",
      eventName: "Pick",
      eventType: "click",
      url: "#",
      upperMethod: "POST",
      typeDefs: [
        "export interface PickItemButtonProps { onTrigger?: (...args: unknown[]) => unknown; }",
      ],
      actionSteps: [eventTargetStep, nestedAndHyphenStep],
    });

    expect(buttonCode).toContain('"currentTarget.value"?: string;');
    expect(buttonCode).toContain('"target.files[0].name"?: string;');
    expect(buttonCode).toContain('"currentTarget.aria-label"?: string;');
    expect(buttonCode).toContain('"currentTarget.value":');
    expect(buttonCode).toContain("instanceof HTMLInputElement");
    expect(buttonCode).toContain('"target.files[0].name":');
    expect(buttonCode).toContain(".files?.[0]?.name");
    expect(buttonCode).toContain('"currentTarget.aria-label":');
    expect(buttonCode).toContain('getAttribute("aria-label")');
    expect(buttonCode).not.toContain("as unknown as");
    expect(buttonCode).toContain('setEmail?: (value: string) => void;');
    expect(buttonCode).toContain('const _hookVal = eventTarget?.["currentTarget.value"];');
    expect(buttonCode).toContain('if (typeof _hookVal === "string") {');
    expect(buttonCode).toContain('ctx.hooks?.setEmail?.(_hookVal);');

    const formCode = generateInteractiveFormEventTemplate({
      componentName: "EmailForm",
      eventName: "Save Email",
      eventType: "submit",
      url: "#",
      upperMethod: "POST",
      typeDefs: [
        "export interface EmailFormProps { onTrigger?: (...args: unknown[]) => unknown; }",
      ],
      params: {
        methodBadgeClass: "",
        mergedPathParams: [],
        mergedQueryParams: [],
        mergedHeaders: [],
        bodyFields: [],
        rawJsonTemplate: "",
        inferredJsonFields: [],
        isBodyAllowedMethod: true,
        hasPathParams: false,
        hasQueryParams: false,
        hasHeaders: false,
        hasBodyFields: false,
        hasRawJson: false,
        hasFields: false,
        upperMethod: "POST",
        pathParamsDefault: "{}",
        queryParamsDefault: "{}",
        headersDefault: "{}",
        bodyFieldsDefault: "{}",
        defaultRawJsonString: '""',
      },
      actionSteps: [eventTargetStep],
    });

    expect(formCode).toContain('"currentTarget.value"?: string;');
    expect(formCode).toContain('"currentTarget.value":');
    expect(formCode).toContain("instanceof HTMLInputElement");
    expect(formCode).not.toContain("as unknown as");
    expect(formCode).toContain('setEmail?: (value: string) => void;');
    expect(formCode).toContain('const _hookVal = eventTarget?.["currentTarget.value"];');
    expect(formCode).toContain('if (typeof _hookVal === "string") {');
    expect(formCode).toContain('ctx.hooks?.setEmail?.(_hookVal);');
  });

  it("compiles section and StudioPageView hook_call + event_target actions with zero tsc errors and no any/unknown/as casts", () => {
    const app: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "My Web App", appSlug: "my-web-app" },
    };

    const dbEntity: BackendNode = {
      id: "entity-acc",
      type: "entity",
      position: { x: -200, y: 0 },
      fractionalIndex: "a0a",
      data: {
        label: "Account",
        tableName: "account",
        columns: [
          { name: "id", type: "string", isPrimaryKey: true, isNotNull: true },
          { name: "providerId", type: "string", isNotNull: true },
        ],
      },
    };

    const signupPage: BackendNode = {
      id: "page-signup",
      type: "webPage",
      position: { x: 0, y: 200 },
      fractionalIndex: "a1",
      data: {
        label: "/signup",
        route: "/signup",
        appSlug: "my-web-app",
        zoneId: "public",
        sections: [
          {
            id: "sec-main",
            name: "Main Content",
            renderMode: "client",
            localHooks: [
              { id: "email", name: "email", hookType: "useState", valueType: "string", setterName: "setEmail", initialValue: '""' },
              { id: "password", name: "password", hookType: "useState", valueType: "string", setterName: "setPassword", initialValue: '""' },
              { id: "name", name: "name", hookType: "useState", valueType: "string", initialValue: "demo name" },
            ],
            actions: [
              {
                id: "act-name",
                name: "onChange name",
                event: "change",
                actionSteps: [
                  {
                    id: "st-name",
                    order: 1,
                    type: "hook_call",
                    hookNodeId: "local:section:sec-main",
                    hookId: "name",
                    hookName: "name",
                    hookType: "useState",
                    hookCallMode: "setter",
                    hookSetterName: "setName",
                    hookValueSource: { kind: "event_target", targetRef: "currentTarget", propPath: "value" },
                  },
                ],
              },
              {
                id: "act-email",
                name: "onChange email",
                event: "change",
                actionSteps: [
                  {
                    id: "st-email",
                    order: 1,
                    type: "hook_call",
                    hookNodeId: "local:section:sec-main",
                    hookId: "email",
                    hookName: "email",
                    hookType: "useState",
                    hookCallMode: "setter",
                    hookSetterName: "setEmail",
                    hookValueSource: { kind: "event_target", targetRef: "currentTarget", propPath: "value" },
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const loginBase = buildDefaultPageStudioRoot("LoginPage", false);
    const loginSection = buildDefaultStudioNode({
      id: "sec-frame-login",
      name: "Login Form",
      componentType: "stack-v",
    });
    const pwdInput = buildDefaultStudioNode({
      id: "node-pwd-input",
      name: "Input",
      componentType: "input",
    });
    if (pwdInput.nodeType === "component") {
      pwdInput.label = "Input";
      pwdInput.triggerEvent = "change";
      pwdInput.actionId = "act-pwd";
      pwdInput.actionName = "handlePasswordChange";
      pwdInput.propMappings = { placeholder: "demo" };
    }
    const showCheckbox = buildDefaultStudioNode({
      id: "node-show-chk",
      name: "Checkbox",
      componentType: "checkbox",
    });
    if (showCheckbox.nodeType === "component") {
      showCheckbox.label = "Show";
      showCheckbox.triggerEvent = "change";
      showCheckbox.actionId = "act-show";
      showCheckbox.actionName = "handleShowPasswordChange";
    }
    let loginStudioRoot = insertStudioNode(loginBase, loginBase.id, loginSection, 0);
    loginStudioRoot = insertStudioNode(loginStudioRoot, loginSection.id, pwdInput, 0);
    loginStudioRoot = insertStudioNode(loginStudioRoot, loginSection.id, showCheckbox, 1);

    const loginPage: BackendNode = {
      id: "page-login",
      type: "webPage",
      position: { x: 200, y: 200 },
      fractionalIndex: "a2",
      data: {
        label: "/login",
        route: "/login",
        appSlug: "my-web-app",
        zoneId: "public",
        studioEnabled: true,
        studioSchemaVersion: 2,
        studioRoot: loginStudioRoot,
        sections: [
          {
            id: "sec-login",
            name: "Login Form",
            renderMode: "client",
            localHooks: [
              { id: "hook-email", name: "email", hookType: "useState", valueType: "string", setterName: "setEmail", initialValue: "demo mail" },
              { id: "hook-pwd", name: "password", hookType: "useState", valueType: "string", setterName: "setPassword", initialValue: '""' },
              { id: "hook-show", name: "showPassword", hookType: "useState", valueType: "boolean", setterName: "setShowPassword", initialValue: "false" },
              { id: "hook-load", name: "loading", hookType: "useState", valueType: "boolean", setterName: "setLoading", initialValue: "false" },
              { id: "hook-test", name: "test", hookType: "useState", valueType: "Account[]", initialValue: "[]" },
            ],
            actions: [
              {
                id: "act-pwd",
                name: "handlePasswordChange",
                event: "change",
                actionSteps: [
                  {
                    id: "st-pwd",
                    order: 1,
                    type: "hook_call",
                    hookNodeId: "local:section:sec-login",
                    hookId: "hook-pwd",
                    hookName: "password",
                    hookType: "useState",
                    hookCallMode: "setter",
                    hookSetterName: "setPassword",
                    hookValueSource: { kind: "event_target", targetRef: "currentTarget", propPath: "value" },
                  },
                ],
              },
              {
                id: "act-show",
                name: "handleShowPasswordChange",
                event: "change",
                actionSteps: [
                  {
                    id: "st-show",
                    order: 1,
                    type: "hook_call",
                    hookNodeId: "local:section:sec-login",
                    hookId: "hook-show",
                    hookName: "showPassword",
                    hookType: "useState",
                    hookCallMode: "setter",
                    hookSetterName: "setShowPassword",
                    hookValueSource: { kind: "event_target", targetRef: "currentTarget", propPath: "value" },
                  },
                ],
              },
              {
                id: "act-load",
                name: "handleLoadingChange",
                event: "change",
                actionSteps: [
                  {
                    id: "st-load",
                    order: 1,
                    type: "hook_call",
                    hookNodeId: "local:section:sec-login",
                    hookId: "hook-load",
                    hookName: "loading",
                    hookType: "useState",
                    hookCallMode: "setter",
                    hookSetterName: "setLoading",
                    hookValueSource: { kind: "event_target", targetRef: "currentTarget", propPath: "value" },
                  },
                ],
              },
              {
                id: "act-load-bool",
                name: "handleSetLoadingTrue",
                event: "click",
                actionSteps: [
                  {
                    id: "st-load-bool",
                    order: 1,
                    type: "hook_call",
                    hookNodeId: "local:section:sec-login",
                    hookId: "hook-load",
                    hookName: "loading",
                    hookType: "useState",
                    hookCallMode: "setter",
                    hookSetterName: "setLoading",
                    hookValueSource: { kind: "literal", value: "true" },
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const result = compileMonorepo([app, dbEntity, signupPage, loginPage], [], [], [], [], "TestProject");
    const webFiles = result.files.filter(
      (f) =>
        f.filename.startsWith("apps/my-web-app/app/") &&
        (f.filename.endsWith(".ts") || f.filename.endsWith(".tsx")),
    );
    expect(webFiles.length).toBeGreaterThan(0);

    for (const wf of webFiles) {
      expect(wf.content).not.toMatch(/:\s*any\b|<any>|as\s+[A-Za-z0-9_]+/);
      expect(wf.content).not.toMatch(/\bunknown\b/);
    }

    const targetFiles = webFiles.filter(
      (f) =>
        f.filename.includes("/signup/_components/main-content/") ||
        f.filename.includes("/login/_components/studio/"),
    );
    expect(targetFiles.length).toBeGreaterThanOrEqual(8);

    const stubs = `
      declare module "@workspace/ui/components/button" {
        import type { MouseEvent, ReactNode } from "react";
        export function Button(props: { onClick?: (e: MouseEvent) => void; disabled?: boolean; className?: string; children?: ReactNode }): ReactNode;
      }
      declare module "@workspace/ui/components/input" {
        import type { ReactNode } from "react";
        export function Input(props: { type?: string; placeholder?: string; className?: string }): ReactNode;
      }
      declare module "@workspace/ui/components/checkbox" {
        import type { ReactNode } from "react";
        export function Checkbox(props: { id?: string; checked?: boolean; onCheckedChange?: (v: boolean) => void }): ReactNode;
      }
      declare module "@workspace/ui/components/label" {
        import type { ReactNode } from "react";
        export function Label(props: { htmlFor?: string; className?: string; children?: ReactNode }): ReactNode;
      }
      declare module "@workspace/types" {
        export interface Account { id: string; providerId: string; }
      }
      declare module "*.module.css" {
        const classes: Record<string, string>;
        export default classes;
      }
    `;

    const webRoot = path.resolve(__dirname, "../../..");
    const virtualRoot = path.join(webRoot, "__virtual_hook_test__");
    const normalize = (p: string) => p.replace(/\\/g, "/");
    const fileMap = new Map<string, string>();
    fileMap.set(normalize(path.join(virtualRoot, "stubs.d.ts")), stubs);
    for (const wf of targetFiles) {
      fileMap.set(normalize(path.join(virtualRoot, wf.filename)), wf.content);
    }

    const options: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      typeRoots: [path.join(webRoot, "node_modules/@types")],
    };

    const defaultHost = ts.createCompilerHost(options);
    const resolutionHost: ts.ModuleResolutionHost = {
      fileExists: (f) => fileMap.has(normalize(f)) || defaultHost.fileExists(f),
      readFile: (f) => fileMap.get(normalize(f)) ?? defaultHost.readFile(f),
      directoryExists: (d) =>
        normalize(d).startsWith(normalize(virtualRoot)) ||
        (defaultHost.directoryExists ? defaultHost.directoryExists(d) : true),
      realpath: (p) => (defaultHost.realpath ? defaultHost.realpath(p) : p),
    };
    const host: ts.CompilerHost = {
      ...defaultHost,
      fileExists: resolutionHost.fileExists,
      readFile: resolutionHost.readFile,
      directoryExists: resolutionHost.directoryExists,
      realpath: resolutionHost.realpath,
      getSourceFile: (f, langVersion) => {
        const txt = fileMap.get(normalize(f));
        if (txt !== undefined) return ts.createSourceFile(f, txt, langVersion);
        return defaultHost.getSourceFile(f, langVersion);
      },
      resolveModuleNameLiterals: (lits, containingFile) =>
        lits.map((lit) =>
          ts.resolveModuleName(lit.text, normalize(containingFile), options, resolutionHost),
        ),
    };

    const program = ts.createProgram(Array.from(fileMap.keys()), options, host);
    const diagnostics = ts
      .getPreEmitDiagnostics(program)
      .filter((d) => !d.file || normalize(d.file.fileName).startsWith(normalize(virtualRoot)));
    const formatted = diagnostics.map(
      (d) =>
        `${d.file?.fileName ?? ""}:${d.start ?? 0} TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`,
    );
    expect(formatted).toEqual([]);
  }, 30_000);
});
