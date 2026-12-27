import { describe, it, expect } from "vitest";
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

    expect(buttonCode).toContain("eventTarget?: Record<string, string | number | boolean | null | undefined>;");
    expect(buttonCode).toContain('"currentTarget.value":');
    expect(buttonCode).toContain("instanceof HTMLInputElement");
    expect(buttonCode).toContain('"target.files[0].name":');
    expect(buttonCode).toContain(".files?.[0]?.name");
    expect(buttonCode).toContain('"currentTarget.aria-label":');
    expect(buttonCode).toContain('getAttribute("aria-label")');
    expect(buttonCode).not.toContain("as unknown as");
    expect(buttonCode).toContain('ctx.hooks?.setEmail?.(eventTarget?.["currentTarget.value"]);');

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

    expect(formCode).toContain('"currentTarget.value":');
    expect(formCode).toContain("instanceof HTMLInputElement");
    expect(formCode).not.toContain("as unknown as");
    expect(formCode).toContain('ctx.hooks?.setEmail?.(eventTarget?.["currentTarget.value"]);');
  });
});
