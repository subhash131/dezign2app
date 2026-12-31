import { describe, expect, it } from "vitest";
import type { PageSection, SectionComponentBinding } from "../../types/simulation";
import type { StudioComponentNode, StudioFrameNode } from "../../types/studio";
import {
  areSectionsComponentBindingsEqual,
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  evaluateVisibilityRule,
  findStudioNodeById,
  formatVisibilityRuleBadge,
  insertStudioNode,
  migrateSectionsGridToStudioTree,
  projectStudioTreeToSectionBindings,
  reconcileSectionsWithStudioTree,
} from "../treeEngine";

describe("Studio <-> WebPageNode syncMapping", () => {
  it("populates unified bindings and eventBindings during legacy migration", () => {
    const sections: PageSection[] = [
      {
        id: "sec-1",
        name: "Auth Form",
        renderMode: "client",
        actions: [{ id: "act-login", name: "handleLogin", event: "click" }],
        componentBindings: [
          {
            id: "inp-email",
            name: "EmailInput",
            componentType: "input",
            label: "Email",
            valueStateName: "email",
            valueSourceType: "store",
            valueStoreName: "AuthStore",
            disabledStateName: "isSubmitting",
            visibilityRule: {
              mode: "state_falsy",
              stateName: "isAuthenticated",
              storeName: "AuthStore",
            },
          },
          {
            id: "btn-submit",
            name: "LoginBtn",
            componentType: "button",
            label: "Sign In",
            triggerEvent: "click",
            actionId: "act-login",
            actionName: "handleLogin",
          },
        ],
      },
    ];

    const root = migrateSectionsGridToStudioTree(sections, {
      isLayout: false,
      pageName: "Login",
    });

    const emailNode = findStudioNodeById(root, "inp-email") as StudioComponentNode;
    expect(emailNode.bindings?.value).toEqual({
      kind: "state",
      stateName: "email",
      storeName: "AuthStore",
      sourceType: "store",
    });
    expect(emailNode.bindings?.disabled).toEqual({
      kind: "state",
      stateName: "isSubmitting",
      sourceType: "local",
    });
    expect(emailNode.visibilityRule).toEqual({
      mode: "state_falsy",
      stateName: "isAuthenticated",
      storeName: "AuthStore",
    });

    const btnNode = findStudioNodeById(root, "btn-submit") as StudioComponentNode;
    expect(btnNode.eventBindings?.click).toEqual({
      event: "click",
      targetKind: "action",
      actionId: "act-login",
      actionName: "handleLogin",
    });
  });

  it("projects Studio tree components, bindings, events, and visibilityRule back onto PageSections", () => {
    const existingSections: PageSection[] = [
      {
        id: "sec-hero",
        name: "Hero",
        renderMode: "client",
        states: [{ id: "st-1", name: "showBanner", type: "boolean", defaultValue: true }],
        actions: [{ id: "act-1", name: "subscribe", event: "click" }],
        componentBindings: [],
      },
    ];

    let root = buildDefaultPageStudioRoot("Home", false);
    const secFrame: StudioFrameNode = {
      id: "sec-frame-sec-hero",
      nodeType: "frame",
      name: "Hero",
      label: "Hero",
      sectionId: "sec-hero",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      frameLayout: { display: "stack-v", gap: 12 },
      children: [],
    };
    root = insertStudioNode(root, root.id, secFrame);

    const cta = buildDefaultStudioNode({
      id: "cta-btn",
      name: "SubscribeBtn",
      componentType: "button",
    }) as StudioComponentNode;
    cta.bindings = {
      label: { kind: "static", value: "Join Waitlist" },
      disabled: { kind: "state", stateName: "isPending", storeName: "UiStore", sourceType: "store" },
    };
    cta.eventBindings = {
      click: {
        event: "click",
        targetKind: "action",
        actionId: "act-1",
        actionName: "subscribe",
      },
    };
    cta.visibilityRule = {
      mode: "state_truthy",
      stateName: "showBanner",
    };

    const looseRootBadge = buildDefaultStudioNode({
      id: "badge-root",
      name: "StatusBadge",
      componentType: "badge",
    }) as StudioComponentNode;

    root = insertStudioNode(root, secFrame.id, cta);
    root = insertStudioNode(root, root.id, looseRootBadge);

    const projected = projectStudioTreeToSectionBindings(root, existingSections);
    expect(projected).toHaveLength(1);
    // Preserves section state and actions
    expect(projected[0]!.states).toEqual(existingSections[0]!.states);
    expect(projected[0]!.actions).toEqual(existingSections[0]!.actions);

    const projectedBindings = projected[0]!.componentBindings || [];
    expect(projectedBindings.map((b) => b.id)).toEqual(["cta-btn", "badge-root"]);

    const ctaProjected = projectedBindings[0]!;
    expect(ctaProjected.label).toBe("Join Waitlist");
    expect(ctaProjected.disabledStateName).toBe("isPending");
    expect(ctaProjected.disabledStoreName).toBe("UiStore");
    expect(ctaProjected.actionId).toBe("act-1");
    expect(ctaProjected.actionName).toBe("subscribe");
    expect(ctaProjected.visibilityRule).toEqual({
      mode: "state_truthy",
      stateName: "showBanner",
    });

    // Idempotent equality check
    const projectedAgain = projectStudioTreeToSectionBindings(root, projected);
    expect(areSectionsComponentBindingsEqual(projected, projectedAgain)).toBe(true);
  });

  it("reconciles section additions, renames, deletions, and WebPageNode component updates into Studio tree", () => {
    const initialSections: PageSection[] = [
      {
        id: "sec-1",
        name: "Main",
        renderMode: "client",
        actions: [{ id: "act-a", name: "doA", event: "click" }],
        componentBindings: [
          { id: "c-1", name: "BtnA", componentType: "button", actionId: "act-a", actionName: "doA" },
        ],
      },
    ];

    const studioRoot = migrateSectionsGridToStudioTree(initialSections, {
      isLayout: false,
      pageName: "Dash",
    });

    // User adds sec-2 and a new input on WebPageNode, renames sec-1 -> "Overview", deletes act-a
    const nextBinding: SectionComponentBinding = {
      id: "c-2",
      name: "SearchInput",
      componentType: "input",
      valueStateName: "query",
      propMappings: { placeholder: "Search..." },
    };
    const nextSections: PageSection[] = [
      {
        id: "sec-1",
        name: "Overview",
        renderMode: "server",
        actions: [], // act-a deleted
        componentBindings: [
          { id: "c-1", name: "UpdatedBtn", label: "Updated", componentType: "button" },
        ],
      },
      {
        id: "sec-2",
        name: "Results",
        renderMode: "client",
        actions: [],
        componentBindings: [nextBinding],
      },
    ];

    const reconciled = reconcileSectionsWithStudioTree(studioRoot, nextSections);
    const sec1Frame = findStudioNodeById(reconciled, "sec-frame-sec-1") as StudioFrameNode;
    expect(sec1Frame.name).toBe("Overview");
    expect(sec1Frame.renderMode).toBe("server");

    const updatedBtn = findStudioNodeById(reconciled, "c-1") as StudioComponentNode;
    expect(updatedBtn.label).toBe("Updated");
    // Dangling actionId pruned
    expect(updatedBtn.actionId).toBeUndefined();
    expect(updatedBtn.eventBindings?.click).toBeUndefined();

    const sec2Frame = findStudioNodeById(reconciled, "sec-frame-sec-2") as StudioFrameNode;
    expect(sec2Frame).toBeTruthy();
    const searchNode = findStudioNodeById(reconciled, "c-2") as StudioComponentNode;
    expect(searchNode).toBeTruthy();
    expect(searchNode.bindings?.value).toEqual({
      kind: "state",
      stateName: "query",
      sourceType: "local",
    });

    // Deleting sec-2 rescues its children into root instead of dropping them
    const withoutSec2 = reconcileSectionsWithStudioTree(reconciled, [nextSections[0]!]);
    expect(findStudioNodeById(withoutSec2, "sec-frame-sec-2")).toBeNull();
    expect(findStudioNodeById(withoutSec2, "c-2")).toBeTruthy();
  });

  it("evaluates conditional rendering rules and formats condition badges", () => {
    expect(evaluateVisibilityRule({ mode: "always" }, {})).toBe(true);

    expect(
      evaluateVisibilityRule(
        { mode: "state_truthy", stateName: "isAdmin" },
        { isAdmin: true },
      ),
    ).toBe(true);
    expect(
      evaluateVisibilityRule(
        { mode: "state_truthy", stateName: "isAdmin" },
        { isAdmin: false },
      ),
    ).toBe(false);

    expect(
      evaluateVisibilityRule(
        { mode: "state_falsy", stateName: "isLoading" },
        { isLoading: false },
      ),
    ).toBe(true);

    expect(
      evaluateVisibilityRule(
        { mode: "equals", stateName: "plan", compareValue: "pro" },
        { plan: "pro" },
      ),
    ).toBe(true);

    expect(
      evaluateVisibilityRule(
        { mode: "not_equals", stateName: "status", compareValue: "archived" },
        { status: "active" },
      ),
    ).toBe(true);

    expect(
      evaluateVisibilityRule(
        { mode: "expression", expression: 'role === "owner"' },
        { role: "owner" },
      ),
    ).toBe(true);

    // Unset preview value keeps node visible when defaultWhenUnset=true (Studio canvas safety)
    expect(
      evaluateVisibilityRule(
        { mode: "state_truthy", stateName: "unsetVar" },
        {},
        { defaultWhenUnset: true },
      ),
    ).toBe(true);
    expect(
      evaluateVisibilityRule(
        { mode: "state_truthy", stateName: "unsetVar" },
        {},
        { defaultWhenUnset: false },
      ),
    ).toBe(false);

    expect(
      formatVisibilityRuleBadge({ mode: "equals", stateName: "plan", compareValue: "pro" }),
    ).toBe("if: plan == pro");
    expect(
      formatVisibilityRuleBadge({ mode: "state_falsy", stateName: "isLoading" }),
    ).toBe("if: !isLoading");
  });

  it("preserves and reconciles labelBinding and extraProps two-way between WebPageNode and Studio", () => {
    const sections: PageSection[] = [
      {
        id: "sec-1",
        name: "Main",
        renderMode: "client",
        actions: [],
        componentBindings: [
          {
            id: "btn-cta",
            name: "SubmitBtn",
            label: "SubmitBtn",
            componentType: "button",
            variant: "destructive",
            disabledStateName: "isSaving",
            disabledStoreName: "UiStore",
            propMappings: {
              labelBinding: "ctaText",
              labelMode: "store_var",
              labelStoreName: "UiStore",
              extraProps: {
                className: { mode: "inline", value: "w-full", valueType: "string" },
                "data-testid": { mode: "inline", value: "submit-btn", valueType: "string" },
                disabled: {
                  mode: "store_var",
                  value: "isSaving",
                  storeName: "UiStore",
                  valueType: "boolean",
                },
              },
            },
          },
        ],
      },
    ];

    const root = migrateSectionsGridToStudioTree(sections, {
      isLayout: false,
      pageName: "Form",
    });

    const btnNode = findStudioNodeById(root, "btn-cta") as StudioComponentNode;
    expect(btnNode.bindings?.label).toEqual({
      kind: "state",
      stateName: "ctaText",
      storeName: "UiStore",
      sourceType: "store",
    });
    expect(btnNode.propMappings?.extraProps?.["data-testid"]?.value).toBe("submit-btn");

    const updatedSections: PageSection[] = [
      {
        ...sections[0]!,
        componentBindings: [
          {
            ...sections[0]!.componentBindings![0]!,
            propMappings: {
              labelBinding: "nextCta",
              labelMode: "store_var",
              labelStoreName: "UiStore",
              extraProps: {
                className: { mode: "inline", value: "px-8", valueType: "string" },
                "data-testid": { mode: "inline", value: "updated-btn", valueType: "string" },
              },
            },
          },
        ],
      },
    ];

    const reconciled = reconcileSectionsWithStudioTree(root, updatedSections);
    const reconciledBtn = findStudioNodeById(reconciled, "btn-cta") as StudioComponentNode;
    expect(reconciledBtn.bindings?.label).toEqual({
      kind: "state",
      stateName: "nextCta",
      storeName: "UiStore",
      sourceType: "store",
    });
    expect(reconciledBtn.propMappings?.extraProps?.className?.value).toBe("px-8");
    expect(reconciledBtn.propMappings?.extraProps?.["data-testid"]?.value).toBe("updated-btn");

    const projected = projectStudioTreeToSectionBindings(reconciled, updatedSections);
    const projectedBtn = projected[0]!.componentBindings![0]!;
    expect(projectedBtn.propMappings?.labelBinding).toBe("nextCta");
    expect(projectedBtn.propMappings?.labelMode).toBe("store_var");
    expect(projectedBtn.propMappings?.extraProps?.["data-testid"]?.value).toBe("updated-btn");
  });

  it("collects nested slotted components (e.g. buttons inside card -> card-content -> frame)", () => {
    const existingSections: PageSection[] = [
      { id: "sec-main", name: "Main", renderMode: "client", actions: [] },
    ];
    let root = buildDefaultPageStudioRoot("Home", false);
    const secFrame: StudioFrameNode = {
      id: "sec-frame-sec-main",
      nodeType: "frame",
      name: "Main",
      label: "Main",
      sectionId: "sec-main",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      frameLayout: { display: "stack-v", gap: 12 },
      children: [],
    };
    const innerBtn = buildDefaultStudioNode({
      id: "btn-1",
      name: "Button 1",
      componentType: "button",
    }) as StudioComponentNode;
    innerBtn.actionId = "act-calc";
    innerBtn.actionName = "handleCalc";
    innerBtn.eventBindings = {
      click: {
        event: "click",
        targetKind: "action",
        actionId: "act-calc",
        actionName: "handleCalc",
      },
    };

    const gridFrame: StudioFrameNode = {
      id: "grid-1",
      name: "Keypad",
      nodeType: "frame",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      frameLayout: { display: "grid", gridColumns: 4, gap: 8 },
      children: [innerBtn],
    };

    const cardContent = buildDefaultStudioNode({
      id: "card-content-1",
      name: "Card Content",
      componentType: "card-content",
    }) as StudioComponentNode;
    cardContent.slots = {
      content: {
        id: "card-content-slot",
        name: "Content",
        nodeType: "frame",
        layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
        frameLayout: { display: "stack-v", gap: 4 },
        children: [gridFrame],
      },
    };

    const card = buildDefaultStudioNode({
      id: "calc-card",
      name: "Calculator Card",
      componentType: "card",
    }) as StudioComponentNode;
    card.slots = {
      content: {
        id: "card-slot",
        name: "Content",
        nodeType: "frame",
        layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
        frameLayout: { display: "stack-v", gap: 4 },
        children: [cardContent],
      },
    };

    root = insertStudioNode(root, root.id, secFrame);
    root = insertStudioNode(root, secFrame.id, card);

    const projected = projectStudioTreeToSectionBindings(root, existingSections);
    const cardBinding = projected[0]!.componentBindings!.find((b) => b.id === "calc-card");
    expect(cardBinding).toBeDefined();
    const projectedBtn = cardBinding!.elements?.find((el) => el.id === "btn-1");
    expect(projectedBtn).toBeDefined();
    expect(projectedBtn?.actionId).toBe("act-calc");
    expect(projectedBtn?.actionName).toBe("handleCalc");
    expect(projectedBtn?.triggerEvent).toBe("click");
  });
});
