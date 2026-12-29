import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { AuthStep } from "../AuthStep";
import { createDefaultFrontendStep } from "../frontendStepFactory";
import { formatStepCodePreview } from "../FrontendStepRowHeader";
import type { BackendNode, FrontendActionStepDraft } from "../types";

vi.mock("@workspace/ui/components/combobox", () => {
  type MockItem = string | { value?: string };
  interface MockComboboxCtx {
    items: MockItem[];
    value?: MockItem | null;
    onValueChange?: (val: MockItem) => void;
    inputValue: string;
    onInputValueChange?: (val: string) => void;
  }
  const Ctx = React.createContext<MockComboboxCtx>({ items: [], inputValue: "" });
  const GroupCtx = React.createContext<MockItem[]>([]);
  const getItemKey = (item: MockItem, idx: number): React.Key =>
    typeof item === "object" && item !== null && item.value !== undefined ? item.value : idx;
  return {
    Combobox: ({
      items = [],
      value,
      onValueChange,
      inputValue = "",
      onInputValueChange,
      children,
    }: {
      items?: MockItem[];
      value?: MockItem | null;
      onValueChange?: (val: MockItem) => void;
      inputValue?: string;
      onInputValueChange?: (val: string) => void;
      children?: React.ReactNode;
    }) => (
      <Ctx.Provider value={{ items, value, onValueChange, inputValue, onInputValueChange }}>
        <div>{children}</div>
      </Ctx.Provider>
    ),
    ComboboxInput: ({
      placeholder,
      onKeyDown,
      onBlur,
      disabled,
    }: {
      placeholder?: string;
      onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
      onBlur?: React.FocusEventHandler<HTMLInputElement>;
      disabled?: boolean;
    }) => {
      const ctx = React.useContext(Ctx);
      return (
        <input
          role="combobox"
          disabled={disabled}
          placeholder={placeholder}
          value={ctx.inputValue}
          onChange={(e) => ctx.onInputValueChange?.(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
        />
      );
    },
    ComboboxContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    ComboboxEmpty: ({ children }: { children?: React.ReactNode }) => {
      const ctx = React.useContext(Ctx);
      return ctx.items.length === 0 ? <div>{children}</div> : null;
    },
    ComboboxGroup: ({
      items = [],
      children,
    }: {
      items?: MockItem[];
      children?: React.ReactNode;
    }) => (
      <GroupCtx.Provider value={items}><div>{children}</div></GroupCtx.Provider>
    ),
    ComboboxLabel: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    ComboboxCollection: ({
      children,
    }: {
      children?: React.ReactNode | ((item: MockItem) => React.ReactNode);
    }) => {
      const items = React.useContext(GroupCtx);
      return (
        <>
          {typeof children === "function"
            ? items.map((item, idx) => (
                <React.Fragment key={getItemKey(item, idx)}>{children(item)}</React.Fragment>
              ))
            : children}
        </>
      );
    },
    ComboboxList: ({
      children,
    }: {
      children?: React.ReactNode | ((item: MockItem) => React.ReactNode);
    }) => {
      const ctx = React.useContext(Ctx);
      return (
        <div role="listbox">
          {typeof children === "function"
            ? ctx.items.map((item, idx) => (
                <React.Fragment key={getItemKey(item, idx)}>{children(item)}</React.Fragment>
              ))
            : children}
        </div>
      );
    },
    ComboboxItem: ({
      value,
      children,
    }: {
      value: MockItem;
      children?: React.ReactNode;
    }) => {
      const ctx = React.useContext(Ctx);
      const id = typeof value === "object" && value !== null ? value.value : value;
      return (
        <button
          type="button"
          role="option"
          data-testid={`combobox-item-${id}`}
          onClick={() => {
            ctx.onValueChange?.(value);
            if (typeof value === "string") ctx.onInputValueChange?.(value);
          }}
        >
          {children}
        </button>
      );
    },
  };
});

vi.mock("@workspace/ui/components/popover", () => ({
  Popover: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  PopoverTrigger: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  PopoverContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@workspace/ui/components/switch", () => ({
  Switch: ({
    checked,
    onCheckedChange,
  }: {
    checked?: boolean;
    onCheckedChange?: (val: boolean) => void;
  }) => (
    <input
      type="checkbox"
      data-testid="mock-switch"
      checked={Boolean(checked)}
      onChange={(e) => onCheckedChange?.(e.target.checked)}
    />
  ),
}));

const MockSelectContext = React.createContext<{
  onValueChange?: (val: string) => void;
}>({});

vi.mock("@workspace/ui/components/select", () => ({
  Select: ({
    children,
    value,
    onValueChange,
  }: {
    children?: React.ReactNode;
    value?: string;
    onValueChange?: (val: string) => void;
  }) => (
    <MockSelectContext.Provider value={{ onValueChange }}>
      <div
        data-testid="mock-select"
        data-value={value}
        onClick={() => {
          if (value === "signOut") {
            onValueChange?.("signInSocial");
          }
        }}
      >
        {children}
      </div>
    </MockSelectContext.Provider>
  ),
  SelectTrigger: ({ children }: { children?: React.ReactNode }) => (
    <button type="button" data-testid="select-trigger">
      {children}
    </button>
  ),
  SelectValue: ({ placeholder }: { placeholder?: string }) => (
    <span>{placeholder}</span>
  ),
  SelectContent: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SelectItem: ({
    children,
    value,
  }: {
    children?: React.ReactNode;
    value?: string;
  }) => {
    const ctx = React.useContext(MockSelectContext);
    return (
      <div
        data-testid={`select-item-${value}`}
        data-value={value}
        onClick={(e) => {
          e.stopPropagation();
          if (value !== undefined) ctx.onValueChange?.(value);
        }}
      >
        {children}
      </div>
    );
  },
}));

describe("AuthStep and frontendStepFactory", () => {
  it("creates a default auth step via createDefaultFrontendStep", () => {
    const step = createDefaultFrontendStep("auth", 1);
    expect(step.type).toBe("auth");
    expect(step.name).toBe("Auth Action");
    expect(step.authOperation).toBe("signOut");
    expect(step.authOutputVariable).toBe("authResult");
  });

  it("formats preview code for different auth operations", () => {
    const signOutStep: FrontendActionStepDraft = {
      id: "s1",
      order: 1,
      type: "auth",
      name: "Logout",
      authOperation: "signOut",
    };
    expect(formatStepCodePreview(signOutStep, [], [])).toBe("await authClient.signOut()");

    const socialStep: FrontendActionStepDraft = {
      id: "s2",
      order: 1,
      type: "auth",
      name: "Social Login",
      authOperation: "signInSocial",
      authProvider: "github",
    };
    expect(formatStepCodePreview(socialStep, [], [])).toBe(
      'await authClient.signIn.social({ provider: "github" })',
    );

    const emailStep: FrontendActionStepDraft = {
      id: "s3",
      order: 1,
      type: "auth",
      name: "Email Login",
      authOperation: "signInWithEmail",
    };
    expect(formatStepCodePreview(emailStep, [], [])).toBe(
      "await authClient.signIn.email({ email, password })",
    );

    const mappedEmailStep: FrontendActionStepDraft = {
      id: "s3b",
      order: 1,
      type: "auth",
      name: "Email Login Mapped",
      authOperation: "signInWithEmail",
      authEmailSource: { kind: "state_var", sourceType: "local", stateKey: "email" },
      authPasswordSource: { kind: "user_input", fieldName: "pass" },
    };
    expect(formatStepCodePreview(mappedEmailStep, [], [])).toBe(
      "await authClient.signIn.email({ email: state.email, password: input.pass })",
    );

    const orgStep: FrontendActionStepDraft = {
      id: "s4",
      order: 1,
      type: "auth",
      name: "Set Org",
      authOperation: "setActiveOrg",
    };
    expect(formatStepCodePreview(orgStep, [], [])).toBe(
      "await authClient.organization.setActive({ organizationId })",
    );

    const sessionStep: FrontendActionStepDraft = {
      id: "s5",
      order: 1,
      type: "auth",
      name: "Get Session",
      authOperation: "getSession",
    };
    expect(formatStepCodePreview(sessionStep, [], [])).toBe(
      "await authClient.getSession()",
    );
  });

  it("renders AuthStep component for signOut with guidance text", () => {
    const step: FrontendActionStepDraft = {
      id: "step-auth-1",
      order: 1,
      type: "auth",
      name: "Logout",
      authOperation: "signOut",
    };

    const onUpdate = vi.fn();

    render(
      <AuthStep
        draft={step}
        onChange={onUpdate}
        allNodes={[]}
      />,
    );

    expect(screen.getByText("Auth Operation")).toBeDefined();
    expect(screen.getByText(/Session Termination/i)).toBeDefined();
    expect(screen.getByText(/invalidate the server session/i)).toBeDefined();
  });

  it("renders social provider selector and callback URL for signInSocial", () => {
    const step: FrontendActionStepDraft = {
      id: "step-auth-2",
      order: 1,
      type: "auth",
      name: "Social Login",
      authOperation: "signInSocial",
      authProvider: "google",
      authCallbackUrl: "/dashboard",
    };

    const onUpdate = vi.fn();

    render(
      <AuthStep
        draft={step}
        onChange={onUpdate}
        allNodes={[]}
      />,
    );

    expect(screen.getByText("OAuth Social Provider")).toBeDefined();
    expect(screen.getByText("Post-Login Callback URL")).toBeDefined();

    const callbackInput = screen.getByDisplayValue("/dashboard");
    expect(callbackInput).toBeDefined();

    fireEvent.change(callbackInput, { target: { value: "/home" } });
    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        authCallbackUrl: "/home",
      }),
    );
  });

  it("preserves and allows editing state_var, route_param, and prior step mappings for signUpWithEmail", () => {
    const pageNode: BackendNode = {
      id: "wp-signup",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Sign Up",
        path: "/register",
        sections: [
          {
            id: "sec-1",
            name: "Auth",
            states: [
              { id: "st-name", name: "fullName", type: "string", defaultValue: "" },
              { id: "st-email", name: "userEmail", type: "string", defaultValue: "" },
            ],
            actions: [],
          },
        ],
      },
    };

    const storeNode: BackendNode = {
      id: "store-auth",
      type: "state_store",
      position: { x: 100, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "AuthStore",
        storeName: "AuthStore",
        fields: [{ id: "f1", name: "password", type: "string" }],
      },
    };

    const priorStep: FrontendActionStepDraft = {
      id: "step-tr-1",
      order: 1,
      type: "transform",
      outputVariable: "normalizedPayload",
      transformerName: "normalize",
    };

    const signUpStep: FrontendActionStepDraft = {
      id: "step-auth-signup",
      order: 2,
      type: "auth",
      authOperation: "signUpWithEmail",
      authNameSource: { kind: "state_var", sourceType: "local", stateKey: "fullName" },
      authEmailSource: { kind: "state_var", sourceType: "local", stateKey: "userEmail" },
      authPasswordSource: {
        kind: "state_var",
        sourceType: "store",
        storeNodeId: "store-auth",
        storeName: "AuthStore",
        stateKey: "password",
      },
    };

    const onUpdate = vi.fn();

    render(
      <AuthStep
        draft={signUpStep}
        allSteps={[priorStep, signUpStep]}
        stepIndex={1}
        allNodes={[pageNode, storeNode]}
        webPageNodeId="wp-signup"
        onChange={onUpdate}
      />,
    );

    // Displays actual mapped state keys rather than overwriting them with hardcoded "name"/"email"
    expect(screen.getByDisplayValue("fullName")).toBeDefined();
    expect(screen.getByDisplayValue("userEmail")).toBeDefined();
    expect(screen.getByDisplayValue("password")).toBeDefined();
    expect(screen.getByText("state.fullName")).toBeDefined();
    expect(screen.getByText("AuthStore.password")).toBeDefined();

    // Update email state variable without losing state_var source kind
    const emailInput = screen.getByDisplayValue("userEmail");
    fireEvent.change(emailInput, { target: { value: "accountEmail" } });
    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        authEmailSource: {
          kind: "state_var",
          sourceType: "local",
          stateKey: "accountEmail",
        },
      }),
    );

    // Switch name source kind to prior step directly via unified StepCombobox
    const prevRespItems = screen.getAllByTestId("combobox-item-step:step-tr-1");
    fireEvent.click(prevRespItems[0]!);
    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        authNameSource: {
          kind: "prev_response",
          stepId: "step-tr-1",
          fieldPath: "",
        },
      }),
    );
  });

  it("auto-maps auth inputs against page state, store fields, and form inputs", () => {
    const pageNode: BackendNode = {
      id: "wp-login",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Login",
        path: "/login",
        sections: [
          {
            id: "sec-1",
            name: "LoginForm",
            states: [{ id: "st-email", name: "email", type: "string", defaultValue: "" }],
            actions: [],
          },
        ],
      },
    };

    const storeNode: BackendNode = {
      id: "store-1",
      type: "state_store",
      position: { x: 0, y: 100 },
      fractionalIndex: "a1",
      data: {
        label: "SessionStore",
        storeName: "SessionStore",
        fields: [{ id: "f-pw", name: "password", type: "string" }],
      },
    };

    const step: FrontendActionStepDraft = {
      id: "step-auth-login",
      order: 1,
      type: "auth",
      authOperation: "signInWithEmail",
    };

    const onUpdate = vi.fn();

    render(
      <AuthStep
        draft={step}
        allNodes={[pageNode, storeNode]}
        webPageNodeId="wp-login"
        onChange={onUpdate}
      />,
    );

    fireEvent.click(screen.getByText("Auto-map"));
    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        authEmailSource: { kind: "state_var", sourceType: "local", stateKey: "email" },
        authPasswordSource: {
          kind: "state_var",
          sourceType: "store",
          storeNodeId: "store-1",
          storeName: "SessionStore",
          stateKey: "password",
        },
      }),
    );
  });

  it("shows Section useState with sanitized variable names (e.g. email instead of useEmail) scoped to the active section", () => {
    const pageNode: BackendNode = {
      id: "wp-signup",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "/signup",
        path: "/signup",
        sections: [
          {
            id: "sec-signup",
            name: "Signup Form",
            localHooks: [
              { id: "hk-1", name: "useEmail", hookType: "useState", valueType: "string" },
              { id: "hk-2", name: "usePassword", hookType: "useState", valueType: "string" },
              { id: "hk-3", name: "useConfirmPassword", hookType: "useState", valueType: "string" },
              { id: "hk-4", name: "useDisplayName", hookType: "useState", valueType: "string" },
              { id: "hk-5", name: "useError", hookType: "useState", valueType: "string" },
            ],
            actions: [{ id: "act-signup", name: "signUp", event: "submit" }],
          },
          {
            id: "sec-other",
            name: "Other Section",
            localHooks: [
              { id: "hk-other", name: "otherSectionOnly", hookType: "useState", valueType: "string" },
            ],
            actions: [{ id: "act-other", name: "otherAction", event: "click" }],
          },
        ],
      },
    };

    const signUpStep: FrontendActionStepDraft = {
      id: "step-auth-signup",
      order: 1,
      type: "auth",
      authOperation: "signUpWithEmail",
      authNameSource: { kind: "state_var", sourceType: "local", stateKey: "useEmail" },
      authEmailSource: { kind: "state_var", sourceType: "local", stateKey: "useEmail" },
      authPasswordSource: { kind: "state_var", sourceType: "local", stateKey: "usePassword" },
    };

    const onUpdate = vi.fn();

    render(
      <AuthStep
        draft={signUpStep}
        allSteps={[signUpStep]}
        stepIndex={0}
        allNodes={[pageNode]}
        webPageNodeId="wp-signup"
        actionId="act-signup"
        onChange={onUpdate}
      />,
    );

    // Source selector shows "Section useState" instead of "Page / Section State"
    expect(screen.getAllByText(/Section useState$/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Page \/ Section State/i)).toBeNull();
    expect(screen.getAllByText("Section useState Variables").length).toBeGreaterThan(0);

    // Available variables are sanitized (email, password, confirmPassword, displayName, error)
    expect(screen.getAllByText("email (string)").length).toBeGreaterThan(0);
    expect(screen.getAllByText("password (string)").length).toBeGreaterThan(0);
    expect(screen.getAllByText("confirmPassword (string)").length).toBeGreaterThan(0);
    expect(screen.getAllByText("displayName (string)").length).toBeGreaterThan(0);
    expect(screen.getAllByText("error (string)").length).toBeGreaterThan(0);
    expect(screen.queryByText("useEmail (string)")).toBeNull();
    expect(screen.queryByText("usePassword (string)")).toBeNull();
    expect(screen.queryByText("otherSectionOnly (string)")).toBeNull();

    // Legacy stateKey "useEmail" displays normalized as "state.email"
    expect(screen.getAllByText("state.email").length).toBeGreaterThan(0);
    expect(screen.queryByText("state.useEmail")).toBeNull();

    // Step header preview also displays normalized "state.email"
    expect(formatStepCodePreview(signUpStep, [pageNode], [])).toBe(
      "await authClient.signUp.email({ email: state.email, password: state.password, name: state.email })",
    );

    // Auto-map picks clean displayName, email, password
    fireEvent.click(screen.getByText("Auto-map"));
    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        authNameSource: { kind: "state_var", sourceType: "local", stateKey: "displayName" },
        authEmailSource: { kind: "state_var", sourceType: "local", stateKey: "email" },
        authPasswordSource: { kind: "state_var", sourceType: "local", stateKey: "password" },
      }),
    );
  });
});
