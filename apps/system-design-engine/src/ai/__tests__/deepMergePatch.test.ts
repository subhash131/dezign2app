import { describe, expect, it } from "vitest";
import {
  deepMergePlainObjects,
  mergeNamedItemsByIdOrName,
} from "../tools/shared";
import {
  buildSectionActions,
  buildSectionComponents,
  buildSectionStates,
} from "../tools/gateway-and-auth/web-page/upsertWebPageSectionTool";

describe("deepMergePlainObjects & minimal-patch preservation", () => {
  it("recursively merges nested plain objects while preserving unmentioned keys", () => {
    const existing = {
      label: "Auth",
      redirects: {
        signInPageUrl: "/login",
        signUpPageUrl: "/register",
        signInRedirectUrl: "/dashboard",
        signOutRedirectUrl: "/",
      },
      session: {
        expiresIn: 604800,
        cookieCache: {
          enabled: true,
          maxAge: 300,
        },
      },
      tags: ["a", "b"],
    };

    const patch = {
      redirects: {
        signInRedirectUrl: "/app",
      },
      session: {
        cookieCache: {
          maxAge: 600,
        },
      },
      description: undefined,
    };

    const merged = deepMergePlainObjects(existing, patch);

    expect(merged).toEqual({
      label: "Auth",
      redirects: {
        signInPageUrl: "/login",
        signUpPageUrl: "/register",
        signInRedirectUrl: "/app",
        signOutRedirectUrl: "/",
      },
      session: {
        expiresIn: 604800,
        cookieCache: {
          enabled: true,
          maxAge: 600,
        },
      },
      tags: ["a", "b"],
    });
  });

  it("deep-merges matched items in mergeNamedItemsByIdOrName", () => {
    const existing = [
      {
        id: "em-1",
        name: "chat.message",
        namespace: "/chat",
        socketIo: { scope: "io", action: "emit", room: "general" },
      },
    ];
    const incoming = [
      {
        name: "chat.message",
        socketIo: { room: "vip" },
      },
    ];

    const merged = mergeNamedItemsByIdOrName(existing, incoming);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toEqual({
      id: "em-1",
      name: "chat.message",
      namespace: "/chat",
      socketIo: { scope: "io", action: "emit", room: "vip" },
    });
  });

  it("preserves existing action fields and nested configs in buildSectionActions", () => {
    const prevActions = [
      {
        id: "act-1",
        name: "loadOrders",
        event: "onMount",
        description: "Fetch user orders on mount",
        mountConfig: { strategy: "client", cacheMode: "force-cache", revalidateSeconds: 30 },
        eventHandlerConfig: { preventDefault: true, debounceMs: 250 },
        actionSteps: [{ id: "st-1", type: "notification", message: "Loaded" }],
      },
    ];

    const built = buildSectionActions({
      inputActions: [
        {
          name: "loadOrders",
          mountConfig: { revalidateSeconds: 60 },
        },
      ],
      prevActions,
      builtStates: [],
      nodes: [],
      endpoints: [],
      stateStores: [],
      userText: "",
    });

    expect(built).toHaveLength(1);
    expect(built[0]).toMatchObject({
      id: "act-1",
      name: "loadOrders",
      event: "onMount",
      description: "Fetch user orders on mount",
      mountConfig: { strategy: "client", cacheMode: "force-cache", revalidateSeconds: 60 },
      eventHandlerConfig: { preventDefault: true, debounceMs: 250 },
      actionSteps: [{ id: "st-1", type: "notification", message: "Loaded" }],
    });
  });

  it("preserves existing component fields and nested propMappings in buildSectionComponents", () => {
    const prevComponents = [
      {
        id: "comp-1",
        name: "SubmitBtn",
        label: "Submit Order",
        componentType: "button",
        variant: "default",
        description: "Submits the checkout form",
        actionId: "act-1",
        actionName: "submitOrder",
        triggerEvent: "click",
        propMappings: {
          labelBinding: "Submit",
          extraProps: {
            size: { mode: "inline", value: "lg" },
          },
        },
      },
    ];

    const built = buildSectionComponents(
      [
        {
          component: "button",
          name: "SubmitBtn",
          propMappings: {
            extraProps: {
              variant: { mode: "inline", value: "destructive" },
            },
          },
        },
      ],
      [],
      [],
      [],
      { prevComponents },
    );

    expect(built).toHaveLength(1);
    expect(built[0]).toMatchObject({
      id: "comp-1",
      name: "SubmitBtn",
      label: "Submit Order",
      componentType: "button",
      variant: "destructive",
      description: "Submits the checkout form",
      actionId: "act-1",
      actionName: "submitOrder",
      triggerEvent: "click",
      propMappings: {
        labelBinding: "Submit",
        extraProps: {
          size: { mode: "inline", value: "lg" },
          variant: { mode: "inline", value: "destructive" },
        },
      },
    });
  });

  it("preserves existing state fields and nested renderConfig in buildSectionStates", () => {
    const prevStates = [
      {
        id: "st-1",
        name: "orders",
        type: "Order[]",
        isArray: true,
        description: "List of orders",
        renderConfig: { format: "table", pageSize: 20 },
      },
    ];

    const built = buildSectionStates(
      [
        {
          name: "orders",
          type: "Order[]",
          renderConfig: { pageSize: 50 },
        },
      ],
      [],
      [],
      prevStates,
    );

    expect(built).toHaveLength(1);
    expect(built[0]).toMatchObject({
      id: "st-1",
      name: "orders",
      type: "Order[]",
      isArray: true,
      description: "List of orders",
      renderConfig: { format: "table", pageSize: 50 },
    });
  });
});
